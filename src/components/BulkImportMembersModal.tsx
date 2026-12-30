import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileSpreadsheet,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  ETHIOPIAN_MONTHS,
  Member,
  MemberCategory,
  MemberStatus,
  SCHEMA_LIMITS,
  formatETB,
  getCurrentEthiopianDate,
} from '../types';
import { Language, TRANSLATIONS } from '../i18n';
import {
  decodeCSVBuffer,
  downloadMembersImportTemplate,
  NewMemberInput,
  ParsedImportMemberRow,
  ParsedPaidMonth,
  parseMembersCSV,
  revalidateParsedImportRows,
} from '../utils/csvImport';
import { getNextAvailableMemberCode } from '../utils/financeEngine';

interface BulkImportMembersModalProps {
  isOpen: boolean;
  existingMembers: Member[];
  sharedSequence?: number;
  lang: Language;
  onClose: () => void;
  onImport: (members: NewMemberInput[]) => Promise<void>;
}

export const BulkImportMembersModal: React.FC<BulkImportMembersModalProps> = ({
  isOpen,
  existingMembers,
  sharedSequence = 0,
  lang,
  onClose,
  onImport,
}) => {
  const t = TRANSLATIONS[lang];
  const currentEth = getCurrentEthiopianDate();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [fileName, setFileName] = useState('');
  const [rawRows, setRawRows] = useState<ParsedImportMemberRow[]>([]);
  const [allowUpdateExisting, setAllowUpdateExisting] = useState(true);
  const [expandedRowIdx, setExpandedRowIdx] = useState<number | null>(null);
  const [perfYearByRow, setPerfYearByRow] = useState<Record<number, number>>({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setError(null);
    }
  }, [isOpen]);

  const parsedRows: ParsedImportMemberRow[] = useMemo(() => {
    if (rawRows.length === 0) return [];
    return revalidateParsedImportRows(rawRows, existingMembers, allowUpdateExisting);
  }, [rawRows, existingMembers, allowUpdateExisting]);

  const validRows = useMemo(() => parsedRows.filter((r) => !r.error), [parsedRows]);
  const invalidRows = useMemo(() => parsedRows.filter((r) => Boolean(r.error)), [parsedRows]);
  const updateCount = useMemo(() => validRows.filter((r) => r.isUpdate).length, [validRows]);

  const paidStats = useMemo(() => {
    let entries = 0;
    let totalETB = 0;
    validRows.forEach((r) => {
      r.paidMonths.forEach((pm) => {
        entries += 1;
        totalETB += pm.amountETB;
      });
    });
    return { entries, totalETB };
  }, [validRows]);

  if (!isOpen) return null;

  const updateRowField = <K extends keyof ParsedImportMemberRow>(
    index: number,
    field: K,
    value: ParsedImportMemberRow[K]
  ) => {
    setRawRows((prev) =>
      prev.map((row, i) => (i === index ? { ...row, [field]: value } : row))
    );
  };

  const updateRowPaidMonth = (
    index: number,
    ethiopianMonth: string,
    ethiopianYear: number,
    rawValue: string
  ) => {
    const numVal = Number(rawValue);
    setRawRows((prev) =>
      prev.map((row, i) => {
        if (i !== index) return row;
        const filtered = row.paidMonths.filter(
          (pm) => !(pm.ethiopianMonth === ethiopianMonth && pm.ethiopianYear === ethiopianYear)
        );
        if (rawValue.trim() !== '' && Number.isFinite(numVal) && numVal > 0) {
          filtered.push({
            ethiopianMonth,
            ethiopianYear,
            amountETB: numVal,
          });
        }
        return { ...row, paidMonths: filtered };
      })
    );
  };

  const handleRemoveRow = (index: number) => {
    setRawRows((prev) => prev.filter((_, i) => i !== index));
    if (expandedRowIdx === index) {
      setExpandedRowIdx(null);
    } else if (expandedRowIdx !== null && expandedRowIdx > index) {
      setExpandedRowIdx(expandedRowIdx - 1);
    }
  };

  const handleAddBlankRow = () => {
    const candidate = getNextAvailableMemberCode(
      [...existingMembers, ...rawRows],
      sharedSequence
    );

    const nextRow: ParsedImportMemberRow = {
      rowNumber: rawRows.length + 2,
      memberId: candidate,
      fullName: '',
      phoneNumber: '',
      category: 'other',
      email: '',
      city: '',
      registrationDate: new Date().toISOString().slice(0, 10),
      monthlyPledgeETB: 500,
      status: 'monthly',
      paidMonths: [],
      isUpdate: false,
    };
    setRawRows((prev) => [...prev, nextRow]);
    setExpandedRowIdx(rawRows.length);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setError(null);
    if (!file.name.toLowerCase().endsWith('.csv') && !file.type.includes('csv')) {
      setError(t.bulkImport.invalidFile);
      return;
    }

    try {
      const buffer = await file.arrayBuffer();
      const text = decodeCSVBuffer(buffer);
      const rows = parseMembersCSV(text, existingMembers, allowUpdateExisting, sharedSequence);
      if (rows.length === 0) {
        setError(t.bulkImport.emptyCsv);
        setRawRows([]);
        setFileName('');
        return;
      }
      setFileName(file.name);
      setRawRows(rows);
      setExpandedRowIdx(null);
    } catch {
      setError(t.bulkImport.invalidFile);
    }
  };

  const handleImportConfirm = async () => {
    if (validRows.length === 0) return;
    setSubmitting(true);
    setError(null);
    try {
      const payload: NewMemberInput[] = validRows.map((r) => ({
        memberId: r.memberId,
        fullName: r.fullName,
        phoneNumber: r.phoneNumber,
        category: r.category,
        email: r.email,
        city: r.city,
        registrationDate: r.registrationDate,
        monthlyPledgeETB: r.monthlyPledgeETB,
        status: r.status,
        paidMonths: r.paidMonths,
      }));
      await onImport(payload);
      setRawRows([]);
      setFileName('');
      setExpandedRowIdx(null);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bulk import failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleClose = () => {
    if (submitting) return;
    setRawRows([]);
    setFileName('');
    setExpandedRowIdx(null);
    setError(null);
    onClose();
  };

  const getRowPerfYear = (index: number, paidMonths: ParsedPaidMonth[]): number => {
    if (perfYearByRow[index]) return perfYearByRow[index];
    if (paidMonths.length > 0) return paidMonths[0].ethiopianYear;
    return currentEth.year;
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1120]/70 p-4 backdrop-blur-xs">
      <div className="w-full max-w-6xl rounded-2xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-[#1E293B] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileSpreadsheet className="w-5 h-5 text-[#1E3A8A] dark:text-blue-400 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900 dark:text-white truncate">
                {t.bulkImport.title}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {lang === 'om'
                  ? 'Miseensota CSV fe’ame fi raawwii kaffaltii ji’aa osoo hin olkaa’in dura asitti gulaali'
                  : 'Review and edit imported CSV members and monthly paid performance before importing'}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={handleClose}
            aria-label={t.actions.cancel}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4 overflow-y-auto flex-1">
          {error && (
            <div className="rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          {/* Upload, Attached CSV Loader & Template Controls */}
          <div className="rounded-xl border border-dashed border-slate-300 dark:border-[#1E293B] bg-slate-50/70 dark:bg-[#0B1120]/50 p-5 space-y-3">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  {fileName || t.bulkImport.dropHint}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {t.bulkImport.columnsHint} · Fulbaana..Hagayya (ETB)
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,text/csv"
                  onChange={(e) => void handleFileChange(e)}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => downloadMembersImportTemplate()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1E293B] whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{t.bulkImport.downloadTemplate}</span>
                </button>
                <button
                  type="button"
                  onClick={handleAddBlankRow}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1E293B] whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{lang === 'om' ? 'Toora Dabali' : 'Add Row'}</span>
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F3A] hover:bg-[#132f57] dark:bg-blue-700 dark:hover:bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{t.bulkImport.chooseCsv}</span>
                </button>
              </div>
            </div>

            <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={allowUpdateExisting}
                onChange={(e) => setAllowUpdateExisting(e.target.checked)}
                className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
              />
              <span>
                {lang === 'om'
                  ? 'Miseensota MemberID wal-fakkaatu qaban haaromsi fi ji’oota kaffalaman galmeessi'
                  : 'Update existing members matching MemberID & import paid monthly contributions'}
              </span>
            </label>
          </div>

          {/* Editable Parsed Preview */}
          {parsedRows.length > 0 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-4 text-xs">
                <div className="flex flex-wrap items-center gap-4">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>
                      {validRows.length} {t.bulkImport.validCount}
                      {updateCount > 0 ? ` (${updateCount} update)` : ''}
                    </span>
                  </span>
                  {paidStats.entries > 0 && (
                    <span className="inline-flex items-center gap-1.5 font-semibold text-blue-700 dark:text-blue-400 font-mono-tabular">
                      <span>
                        {paidStats.entries} {lang === 'om' ? 'ji’oota kaffalaman' : 'paid months'} ·{' '}
                        {formatETB(paidStats.totalETB)}
                      </span>
                    </span>
                  )}
                  {invalidRows.length > 0 && (
                    <span className="inline-flex items-center gap-1.5 font-semibold text-amber-700 dark:text-amber-400">
                      <AlertCircle className="w-4 h-4" />
                      <span>
                        {invalidRows.length} {t.bulkImport.invalidCount}
                      </span>
                    </span>
                  )}
                </div>

                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  {lang === 'om'
                    ? 'Seelii kamiyyuu irratti cuqaasuun sirreessi; "Raawwii" cuqaasuun ji’oota kaffalaman gulaali.'
                    : 'Edit any cell inline; click Paid Months to edit monthly performance amounts.'}
                </span>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] overflow-x-auto max-h-[420px] overflow-y-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-[#0B1120]">
                    <tr className="border-b border-slate-200 dark:border-[#1E293B] text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      <th className="py-2 px-2.5">#</th>
                      <th className="py-2 px-2.5 min-w-[115px]">{t.labels.memberCode}</th>
                      <th className="py-2 px-2.5 min-w-[160px]">{t.labels.fullName}</th>
                      <th className="py-2 px-2.5 min-w-[125px]">{t.labels.phone}</th>
                      <th className="py-2 px-2.5 min-w-[110px]">{t.labels.category}</th>
                      <th className="py-2 px-2.5 text-right min-w-[100px]">{t.labels.monthlyPledge}</th>
                      <th className="py-2 px-2.5 min-w-[110px]">{t.labels.memberStatusLabel}</th>
                      <th className="py-2 px-2.5 text-right min-w-[155px]">
                        {lang === 'om' ? 'Raawwii (Ji’oota)' : 'Performance (Months)'}
                      </th>
                      <th className="py-2 px-2.5">{t.labels.statusLabel}</th>
                      <th className="py-2 px-2.5 text-right">{t.labels.actions}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#1E293B]/80 text-xs">
                    {parsedRows.map((row, idx) => {
                      const rowPaidTotal = row.paidMonths.reduce((s, pm) => s + pm.amountETB, 0);
                      const isExpanded = expandedRowIdx === idx;
                      const perfYear = getRowPerfYear(idx, row.paidMonths);
                      const availableYears = Array.from(
                        new Set([
                          currentEth.year,
                          currentEth.year - 1,
                          currentEth.year + 1,
                          ...row.paidMonths.map((pm) => pm.ethiopianYear),
                        ])
                      ).sort((a, b) => b - a);

                      return (
                        <React.Fragment key={`${row.rowNumber}-${idx}`}>
                          <tr
                            className={
                              row.error
                                ? 'bg-rose-50/70 dark:bg-rose-950/20'
                                : 'hover:bg-slate-50/80 dark:hover:bg-[#1E293B]/30'
                            }
                          >
                            <td className="py-2 px-2.5 font-mono-tabular text-[11px] text-slate-500">
                              {row.rowNumber}
                            </td>
                            <td className="py-1.5 px-2">
                              <input
                                type="text"
                                maxLength={SCHEMA_LIMITS.MEMBER_CODE}
                                value={row.memberId}
                                onChange={(e) => updateRowField(idx, 'memberId', e.target.value)}
                                className="w-full rounded border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-2 py-1 font-mono-tabular text-xs font-semibold text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-[#203B5B]"
                              />
                              {row.isUpdate && (
                                <span className="mt-0.5 inline-block text-[10px] font-semibold text-blue-700 dark:text-blue-300">
                                  update
                                </span>
                              )}
                            </td>
                            <td className="py-1.5 px-2">
                              <input
                                type="text"
                                maxLength={SCHEMA_LIMITS.MEMBER_FULL_NAME}
                                value={row.fullName}
                                placeholder={t.labels.fullName}
                                onChange={(e) => updateRowField(idx, 'fullName', e.target.value)}
                                className="w-full rounded border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-2 py-1 text-xs font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-[#203B5B]"
                              />
                            </td>
                            <td className="py-1.5 px-2">
                              <input
                                type="text"
                                maxLength={SCHEMA_LIMITS.MEMBER_PHONE}
                                value={row.phoneNumber}
                                placeholder="+251..."
                                onChange={(e) => updateRowField(idx, 'phoneNumber', e.target.value)}
                                className="w-full rounded border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-2 py-1 font-mono-tabular text-xs text-slate-700 dark:text-slate-300 focus:outline-none focus:ring-1 focus:ring-[#203B5B]"
                              />
                            </td>
                            <td className="py-1.5 px-2">
                              <select
                                value={row.category}
                                onChange={(e) =>
                                  updateRowField(idx, 'category', e.target.value as MemberCategory)
                                }
                                className="w-full rounded border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-1.5 py-1 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-[#203B5B]"
                              >
                                {(
                                  [
                                    'student',
                                    'merchant',
                                    'gov_employee',
                                    'self_employed',
                                    'ngo',
                                    'teacher',
                                    'supporter',
                                    'other',
                                  ] as MemberCategory[]
                                ).map((cat) => (
                                  <option key={cat} value={cat}>
                                    {t.memberCategories[cat]}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="py-1.5 px-2">
                              <input
                                type="number"
                                min={0}
                                step="any"
                                value={row.monthlyPledgeETB}
                                onChange={(e) =>
                                  updateRowField(
                                    idx,
                                    'monthlyPledgeETB',
                                    Math.max(0, Number(e.target.value) || 0)
                                  )
                                }
                                className="w-full rounded border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-2 py-1 text-right font-mono-tabular text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-[#203B5B]"
                              />
                            </td>
                            <td className="py-1.5 px-2">
                              <select
                                value={row.status}
                                onChange={(e) =>
                                  updateRowField(idx, 'status', e.target.value as MemberStatus)
                                }
                                className="w-full rounded border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-1.5 py-1 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-[#203B5B]"
                              >
                                {(
                                  ['monthly', 'semi_annual', 'annual', 'active', 'inactive', 'suspended'] as MemberStatus[]
                                ).map((st) => (
                                  <option key={st} value={st}>
                                    {t.status[st]}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="py-1.5 px-2 text-right">
                              <button
                                type="button"
                                onClick={() => setExpandedRowIdx(isExpanded ? null : idx)}
                                className="inline-flex items-center gap-1 rounded border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-2 py-1 text-[11px] font-mono-tabular font-semibold text-emerald-700 dark:text-emerald-400 hover:bg-slate-100 dark:hover:bg-[#1E293B]"
                              >
                                <span>
                                  {row.paidMonths.length > 0
                                    ? `${row.paidMonths.length} (${formatETB(rowPaidTotal)})`
                                    : lang === 'om'
                                    ? 'Gulaali (0)'
                                    : 'Edit (0)'}
                                </span>
                                {isExpanded ? (
                                  <ChevronUp className="w-3 h-3" />
                                ) : (
                                  <ChevronDown className="w-3 h-3" />
                                )}
                              </button>
                            </td>
                            <td className="py-2 px-2.5 whitespace-nowrap">
                              {row.error ? (
                                <span className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                                  {row.error}
                                </span>
                              ) : (
                                <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                                  {lang === 'om' ? 'Qophaa’e' : 'Ready'}
                                </span>
                              )}
                            </td>
                            <td className="py-2 px-2.5 text-right">
                              <button
                                type="button"
                                onClick={() => handleRemoveRow(idx)}
                                title={t.actions.delete}
                                className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>

                          {isExpanded && (
                            <tr className="bg-slate-50/90 dark:bg-[#0B1120]/80">
                              <td colSpan={10} className="p-4 border-t border-slate-200 dark:border-[#1E293B]">
                                <div className="space-y-3">
                                  <div className="grid sm:grid-cols-3 gap-3">
                                    <div>
                                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                                        {t.labels.city}
                                      </label>
                                      <input
                                        type="text"
                                        maxLength={SCHEMA_LIMITS.MEMBER_CITY}
                                        value={row.city}
                                        onChange={(e) => updateRowField(idx, 'city', e.target.value)}
                                        className="w-full rounded border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-2.5 py-1 text-xs text-slate-900 dark:text-white"
                                      />
                                    </div>
                                    <div>
                                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                                        {t.labels.email}
                                      </label>
                                      <input
                                        type="email"
                                        maxLength={SCHEMA_LIMITS.MEMBER_EMAIL}
                                        value={row.email}
                                        onChange={(e) => updateRowField(idx, 'email', e.target.value)}
                                        className="w-full rounded border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-2.5 py-1 text-xs text-slate-900 dark:text-white"
                                      />
                                    </div>
                                    <div>
                                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                                        {t.labels.registrationDate}
                                      </label>
                                      <input
                                        type="date"
                                        value={row.registrationDate || ''}
                                        onChange={(e) =>
                                          updateRowField(
                                            idx,
                                            'registrationDate',
                                            e.target.value || undefined
                                          )
                                        }
                                        className="w-full rounded border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-2.5 py-1 font-mono-tabular text-xs text-slate-900 dark:text-white"
                                      />
                                    </div>
                                  </div>

                                  <div className="pt-2 border-t border-slate-200/80 dark:border-[#1E293B] space-y-2">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <div className="text-[11px] font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                                        <Calendar className="w-3.5 h-3.5 text-[#C6A15B]" />
                                        <span>
                                          {lang === 'om'
                                            ? `Galmee Raawwii Ji’oota Itoophiyaa (${perfYear} E.C.)`
                                            : `Monthly Performance Registration (${perfYear} E.C.)`}
                                        </span>
                                      </div>

                                      <select
                                        value={perfYear}
                                        onChange={(e) =>
                                          setPerfYearByRow((prev) => ({
                                            ...prev,
                                            [idx]: Number(e.target.value),
                                          }))
                                        }
                                        className="rounded border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-2 py-1 font-mono-tabular text-[11px] font-semibold text-slate-800 dark:text-slate-200"
                                      >
                                        {availableYears.map((yr) => (
                                          <option key={yr} value={yr}>
                                            {yr} E.C.
                                          </option>
                                        ))}
                                      </select>
                                    </div>

                                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2">
                                      {ETHIOPIAN_MONTHS.map((m) => {
                                        const match = row.paidMonths.find(
                                          (pm) =>
                                            pm.ethiopianMonth === m &&
                                            pm.ethiopianYear === perfYear
                                        );
                                        return (
                                          <div
                                            key={m}
                                            className="rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] p-2"
                                          >
                                            <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-1 truncate">
                                              {m}
                                            </label>
                                            <input
                                              type="number"
                                              min={0}
                                              step="any"
                                              placeholder="0"
                                              value={match ? match.amountETB : ''}
                                              onChange={(e) =>
                                                updateRowPaidMonth(idx, m, perfYear, e.target.value)
                                              }
                                              className="w-full rounded border border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0B1120] px-2 py-1 text-right font-mono-tabular text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-emerald-600"
                                            />
                                          </div>
                                        );
                                      })}
                                    </div>
                                  </div>
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-slate-200 dark:border-[#1E293B] bg-slate-50/60 dark:bg-[#0B1120]/60 flex items-center justify-end gap-3">
          <button
            type="button"
            disabled={submitting}
            onClick={handleClose}
            className="px-4 py-2 rounded-lg border border-slate-200 dark:border-[#1E293B] text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1E293B]"
          >
            {t.actions.cancel}
          </button>
          <button
            type="button"
            disabled={submitting || validRows.length === 0}
            onClick={() => void handleImportConfirm()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0B1F3A] hover:bg-[#132f57] dark:bg-blue-700 dark:hover:bg-blue-600 text-xs font-semibold text-white disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>
              {submitting
                ? '...'
                : `${t.bulkImport.importBtn} (${validRows.length}${
                    paidStats.entries > 0 ? ` · ${paidStats.entries} paid` : ''
                  })`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
