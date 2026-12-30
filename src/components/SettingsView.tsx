import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ClipboardList,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileArchive,
  FileCode2,
  FolderTree,
  Image as ImageIcon,
  KeyRound,
  Mail,
  MessageSquare,
  Printer,
  Search,
  Send,
  Shield,
  Terminal,
  Trash2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import {
  AdminRole,
  AdminRoleType,
  AuditAction,
  AuditLog,
  AuditTargetType,
  CenterSetting,
  NotificationChannel,
  SCHEMA_LIMITS,
  formatEthiopianDate,
  getCurrentEthiopianDate,
} from '../types';
import { Language, TRANSLATIONS } from '../i18n';
import { PWAInstallButton } from './PWAInstallButton';
import { compressBankImageFile, downloadBankInfoImagePNG } from '../utils/bankImageUtils';
import { BankInfoPrintModal } from './BankInfoPrintModal';
import {
  formatAccountIdentifier,
  isSyntheticUsernameEmail,
} from '../utils/authUsername';
import {
  type AdminLoginInviteDraft,
  buildAdminLoginInviteMessage,
  buildAdminLoginUrl,
  buildAdminShareLinks,
  deduplicateAdminsByEmail,
  generateSecureAdminPassword,
  resolveAdminAccountInput,
} from '../utils/adminCredentials';
import {
  provisionAdminAuthAccount,
  sendAdminPasswordResetEmail,
} from '../utils/adminProvisioning';
import {
  buildFullWebsiteCodeTextFile,
  copyTextWithFallback,
  downloadFullWebsiteCodeText,
  downloadFullWebsiteSourceZip,
  downloadFunctionalWebsiteInstaller,
  downloadSingleSourceFile,
  formatSourceByteSize,
  type WebsiteSourceBundle,
  type WebsiteSourceFileEntry,
} from '../utils/websiteSourceExport';

interface SettingsViewProps {
  centerSettings: CenterSetting;
  admins: AdminRole[];
  auditLogs: AuditLog[];
  isAdmin: boolean;
  isOwner: boolean;
  userRoleLabel?: string;
  currentUserEmail: string;
  lang: Language;
  onSaveSettings: (data: CenterSetting) => Promise<void>;
  onGrantAdmin: (email: string, role: AdminRoleType, companionUid?: string) => Promise<void>;
  onRevokeAdmin: (adminId: string) => Promise<void>;
}

const ACTION_BADGE_STYLES: Record<AuditAction, string> = {
  member_created: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300',
  member_updated: 'bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300',
  member_deleted: 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300',
  pledge_created: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300',
  pledge_amended: 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300',
  pledge_status_changed: 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300',
  obligation_generated: 'bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300',
  contribution_created: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300',
  contribution_updated: 'bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300',
  contribution_verified: 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300',
  contribution_deleted: 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300',
  payment_reversed: 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300',
  notification_sent: 'bg-sky-50 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300',
  admin_granted: 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300',
  admin_revoked: 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300',
  settings_updated: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
};

const ALL_CHANNELS: NotificationChannel[] = ['website', 'whatsapp', 'telegram', 'email', 'sms'];

export const SettingsView: React.FC<SettingsViewProps> = ({
  centerSettings,
  admins,
  auditLogs,
  isAdmin,
  isOwner,
  userRoleLabel,
  currentUserEmail,
  lang,
  onSaveSettings,
  onGrantAdmin,
  onRevokeAdmin,
}) => {
  const t = TRANSLATIONS[lang];
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const currentEth = getCurrentEthiopianDate();

  const [centerName, setCenterName] = useState(centerSettings.centerName);
  const [phone, setPhone] = useState(centerSettings.phone || '');
  const [email, setEmail] = useState(centerSettings.email || '');
  const [bankAccountDetails, setBankAccountDetails] = useState(
    centerSettings.bankAccountDetails || ''
  );
  const [bankInfoImage, setBankInfoImage] = useState(centerSettings.bankInfoImage || '');
  const [monthlyTargetETB, setMonthlyTargetETB] = useState(
    String(centerSettings.monthlyTargetETB ?? 50000)
  );
  const [financialYear, setFinancialYear] = useState(
    String(centerSettings.financialYear ?? currentEth.year)
  );
  const [calendarSystem, setCalendarSystem] = useState<'ethiopian' | 'gregorian'>(
    centerSettings.calendarSystem || 'ethiopian'
  );
  const [memberIdFormat, setMemberIdFormat] = useState(
    centerSettings.memberIdFormat || 'ALF-M-###'
  );
  const [pledgeRefFormat, setPledgeRefFormat] = useState(
    centerSettings.pledgeRefFormat || 'ALF-PLG-####'
  );
  const [receiptFormat, setReceiptFormat] = useState(
    centerSettings.receiptFormat || 'ALF-REC-{YYYY}-####'
  );
  const [reminderDayOfMonth, setReminderDayOfMonth] = useState(
    String(centerSettings.reminderDayOfMonth ?? 20)
  );
  const [allowAdvancePayments, setAllowAdvancePayments] = useState(
    centerSettings.allowAdvancePayments !== false
  );
  const [requirePaymentVerification, setRequirePaymentVerification] = useState(
    Boolean(centerSettings.requirePaymentVerification)
  );
  const [allowMemberSelfRegistration, setAllowMemberSelfRegistration] = useState(
    Boolean(centerSettings.allowMemberSelfRegistration)
  );
  const [enabledChannels, setEnabledChannels] = useState<NotificationChannel[]>(
    centerSettings.enabledChannels || ['website', 'whatsapp', 'telegram', 'email']
  );

  const [savingSettings, setSavingSettings] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [exportingImage, setExportingImage] = useState(false);
  const [printModalOpen, setPrintModalOpen] = useState(false);

  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminDisplayName, setNewAdminDisplayName] = useState('');
  const [newAdminPassword, setNewAdminPassword] = useState('');
  const [showNewAdminPassword, setShowNewAdminPassword] = useState(false);
  const [newAdminRole, setNewAdminRole] = useState<AdminRoleType>('admin');
  const [granting, setGranting] = useState(false);
  const [adminError, setAdminError] = useState<string | null>(null);
  const [adminSuccess, setAdminSuccess] = useState<string | null>(null);
  const [pendingAdminInvite, setPendingAdminInvite] = useState<AdminLoginInviteDraft | null>(null);
  const [revealInvitePassword, setRevealInvitePassword] = useState(false);
  const [copiedInviteKey, setCopiedInviteKey] = useState<string | null>(null);
  const [resettingAdminId, setResettingAdminId] = useState<string | null>(null);

  const [auditSearch, setAuditSearch] = useState('');
  const [auditTypeFilter, setAuditTypeFilter] = useState<'all' | AuditTargetType>('all');

  const [sourceBundle, setSourceBundle] = useState<WebsiteSourceBundle | null>(null);
  const [loadingSourceBundle, setLoadingSourceBundle] = useState(false);
  const [showSourceManifest, setShowSourceManifest] = useState(false);
  const [sourceFileSearch, setSourceFileSearch] = useState('');
  const [selectedSourceFile, setSelectedSourceFile] = useState<WebsiteSourceFileEntry | null>(null);
  const [sourceNotice, setSourceNotice] = useState<string | null>(null);
  const [sourceError, setSourceError] = useState<string | null>(null);

  const ensureWebsiteSourceBundle = async (): Promise<WebsiteSourceBundle> => {
    if (sourceBundle) return sourceBundle;
    setLoadingSourceBundle(true);
    setSourceError(null);
    try {
      const mod = await import('virtual:full-website-source');
      const bundle: WebsiteSourceBundle = mod.default;
      setSourceBundle(bundle);
      if (!selectedSourceFile && bundle.files.length > 0) {
        const preferred =
          bundle.files.find((f: WebsiteSourceFileEntry) => f.path === 'src/App.tsx') ||
          bundle.files[0];
        setSelectedSourceFile(preferred);
      }
      return bundle;
    } finally {
      setLoadingSourceBundle(false);
    }
  };

  const handleDownloadFullCodeText = async () => {
    setSourceNotice(null);
    setSourceError(null);
    try {
      const bundle = await ensureWebsiteSourceBundle();
      const filename = downloadFullWebsiteCodeText(bundle);
      setSourceNotice(`${t.websiteCode.downloadedNotice} ${filename}`);
    } catch (err) {
      setSourceError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDownloadFullCodeZip = async () => {
    setSourceNotice(null);
    setSourceError(null);
    try {
      const bundle = await ensureWebsiteSourceBundle();
      const filename = downloadFullWebsiteSourceZip(bundle);
      setSourceNotice(`${t.websiteCode.downloadedNotice} ${filename}`);
    } catch (err) {
      setSourceError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDownloadFunctionalInstaller = async () => {
    setSourceNotice(null);
    setSourceError(null);
    try {
      const bundle = await ensureWebsiteSourceBundle();
      const filename = downloadFunctionalWebsiteInstaller(bundle);
      setSourceNotice(`${t.websiteCode.downloadedNotice} ${filename}`);
    } catch (err) {
      setSourceError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleCopyFullCode = async () => {
    setSourceNotice(null);
    setSourceError(null);
    try {
      const bundle = await ensureWebsiteSourceBundle();
      const fullText = buildFullWebsiteCodeTextFile(bundle);
      await copyTextWithFallback(fullText);
      setSourceNotice(t.websiteCode.copiedNotice);
    } catch (err) {
      setSourceError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleCopySingleFile = async (file: WebsiteSourceFileEntry) => {
    setSourceNotice(null);
    setSourceError(null);
    try {
      await copyTextWithFallback(file.content);
      setSourceNotice(`${t.websiteCode.copiedFileNotice} (${file.path})`);
    } catch (err) {
      setSourceError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleToggleManifest = async () => {
    setSourceError(null);
    try {
      if (!showSourceManifest) {
        await ensureWebsiteSourceBundle();
        setShowSourceManifest(true);
      } else {
        setShowSourceManifest(false);
      }
    } catch (err) {
      setSourceError(err instanceof Error ? err.message : String(err));
    }
  };

  const filteredSourceFiles = useMemo(() => {
    if (!sourceBundle) return [];
    const q = sourceFileSearch.trim().toLowerCase();
    if (!q) return sourceBundle.files;
    return sourceBundle.files.filter((file) => file.path.toLowerCase().includes(q));
  }, [sourceBundle, sourceFileSearch]);

  const filteredAuditLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return auditLogs.filter((log) => {
      if (auditTypeFilter !== 'all' && log.targetType !== auditTypeFilter) return false;
      if (!q) return true;
      const actionLabel = (t.auditLog.actions[log.action] || log.action).toLowerCase();
      return (
        actionLabel.includes(q) ||
        log.targetLabel.toLowerCase().includes(q) ||
        log.targetId.toLowerCase().includes(q) ||
        (log.details || '').toLowerCase().includes(q) ||
        log.actorEmail.toLowerCase().includes(q) ||
        (log.actorName || '').toLowerCase().includes(q)
      );
    });
  }, [auditLogs, auditSearch, auditTypeFilter, t.auditLog.actions]);

  useEffect(() => {
    setCenterName(centerSettings.centerName);
    setPhone(centerSettings.phone || '');
    setEmail(centerSettings.email || '');
    setBankAccountDetails(centerSettings.bankAccountDetails || '');
    setBankInfoImage(centerSettings.bankInfoImage || '');
    setMonthlyTargetETB(String(centerSettings.monthlyTargetETB ?? 50000));
    setFinancialYear(String(centerSettings.financialYear ?? currentEth.year));
    setCalendarSystem(centerSettings.calendarSystem || 'ethiopian');
    setMemberIdFormat(centerSettings.memberIdFormat || 'ALF-M-###');
    setPledgeRefFormat(centerSettings.pledgeRefFormat || 'ALF-PLG-####');
    setReceiptFormat(centerSettings.receiptFormat || 'ALF-REC-{YYYY}-####');
    setReminderDayOfMonth(String(centerSettings.reminderDayOfMonth ?? 20));
    setAllowAdvancePayments(centerSettings.allowAdvancePayments !== false);
    setRequirePaymentVerification(Boolean(centerSettings.requirePaymentVerification));
    setAllowMemberSelfRegistration(Boolean(centerSettings.allowMemberSelfRegistration));
    setEnabledChannels(
      centerSettings.enabledChannels || ['website', 'whatsapp', 'telegram', 'email']
    );
  }, [centerSettings, currentEth.year]);

  const toggleChannel = (ch: NotificationChannel) => {
    setEnabledChannels((prev) =>
      prev.includes(ch) ? prev.filter((c) => c !== ch) : [...prev, ch]
    );
  };

  const buildCurrentSettingsPayload = (overrideImage?: string): CenterSetting => {
    const cleanName =
      centerName.trim().slice(0, SCHEMA_LIMITS.SETTING_CENTER_NAME) ||
      centerSettings.centerName ||
      t.centerDefaultName;
    const targetNum = Math.min(
      SCHEMA_LIMITS.MAX_TARGET_ETB,
      Math.max(0, Number(monthlyTargetETB) || 0)
    );
    const fyNum = Math.min(2100, Math.max(2000, Number(financialYear) || currentEth.year));
    const remDay = Math.min(30, Math.max(1, Number(reminderDayOfMonth) || 20));

    return {
      centerName: cleanName,
      phone: phone.trim().slice(0, SCHEMA_LIMITS.SETTING_PHONE),
      email: email.trim().slice(0, SCHEMA_LIMITS.SETTING_EMAIL),
      bankAccountDetails: bankAccountDetails
        .trim()
        .slice(0, SCHEMA_LIMITS.SETTING_BANK_DETAILS),
      bankInfoImage: (overrideImage !== undefined ? overrideImage : bankInfoImage).slice(
        0,
        SCHEMA_LIMITS.SETTING_BANK_IMAGE
      ),
      monthlyTargetETB: targetNum,
      defaultCurrency: 'ETB',
      financialYear: fyNum,
      calendarSystem,
      memberIdFormat: memberIdFormat.trim().slice(0, SCHEMA_LIMITS.SETTING_FORMAT) || 'ALF-M-###',
      pledgeRefFormat:
        pledgeRefFormat.trim().slice(0, SCHEMA_LIMITS.SETTING_FORMAT) || 'ALF-PLG-####',
      receiptFormat:
        receiptFormat.trim().slice(0, SCHEMA_LIMITS.SETTING_FORMAT) || 'ALF-REC-{YYYY}-####',
      reminderDayOfMonth: remDay,
      allowAdvancePayments,
      requirePaymentVerification,
      allowMemberSelfRegistration,
      enabledChannels,
    };
  };

  const handleSaveCenter = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = centerName.trim().slice(0, SCHEMA_LIMITS.SETTING_CENTER_NAME);
    if (!cleanName) {
      setSettingsError('Center name is required.');
      return;
    }

    setSavingSettings(true);
    setSettingsError(null);
    try {
      await onSaveSettings(buildCurrentSettingsPayload());
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 3000);
    } catch (err) {
      setSettingsError(err instanceof Error ? err.message : 'Failed to save');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSelectBankImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setSettingsError(null);
    setSavingSettings(true);
    try {
      const compressed = await compressBankImageFile(
        file,
        t.labels.invalidImageFile,
        t.labels.imageTooLarge
      );
      setBankInfoImage(compressed);
      if (isAdmin && centerName.trim()) {
        await onSaveSettings(buildCurrentSettingsPayload(compressed));
        setSavedNotice(true);
        setTimeout(() => setSavedNotice(false), 3000);
      }
    } catch (err) {
      setSettingsError(err instanceof Error ? err.message : t.labels.invalidImageFile);
    } finally {
      setSavingSettings(false);
    }
  };

  const handleRemoveBankImage = async () => {
    setSettingsError(null);
    setBankInfoImage('');
    if (isAdmin && centerName.trim()) {
      setSavingSettings(true);
      try {
        await onSaveSettings(buildCurrentSettingsPayload(''));
        setSavedNotice(true);
        setTimeout(() => setSavedNotice(false), 3000);
      } catch (err) {
        setSettingsError(err instanceof Error ? err.message : 'Failed to remove image');
      } finally {
        setSavingSettings(false);
      }
    }
  };

  const handleDownloadBankPNG = async () => {
    setExportingImage(true);
    setSettingsError(null);
    try {
      await downloadBankInfoImagePNG(buildCurrentSettingsPayload(), lang);
    } catch (err) {
      setSettingsError(err instanceof Error ? err.message : 'Failed to export image');
    } finally {
      setExportingImage(false);
    }
  };

  const resolvedNewAdminPreview = useMemo(
    () => (newAdminEmail.trim() ? resolveAdminAccountInput(newAdminEmail) : null),
    [newAdminEmail]
  );

  const visibleAdmins = useMemo(() => deduplicateAdminsByEmail(admins), [admins]);

  const getBaseAppOrigin = () => {
    if (typeof window !== 'undefined' && window.location?.origin) {
      return window.location.origin;
    }
    return '';
  };

  const handleGenerateAdminPassword = () => {
    const generated = generateSecureAdminPassword(12);
    setNewAdminPassword(generated);
    setShowNewAdminPassword(true);
    setAdminError(null);
  };

  const handleGrant = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminError(null);
    setAdminSuccess(null);

    const resolved = resolveAdminAccountInput(newAdminEmail);
    if (!resolved.valid) {
      setAdminError(
        resolved.errorKey === 'invalid_email'
          ? lang === 'om'
            ? 'Maaloo email sirrii galchaa (fakkeenya: admin@gmail.com).'
            : 'Please enter a valid email address (e.g., admin@gmail.com).'
          : lang === 'om'
          ? 'Imeelii ykn username sirrii (qubee 3–30: qubee, lakkoofsa, ., _, -) galchaa.'
          : 'Enter a valid email or username (3–30 chars: letters, numbers, ., _, -).'
      );
      return;
    }

    const trimmedPassword = newAdminPassword.trim();
    if (trimmedPassword && trimmedPassword.length < 6) {
      setAdminError(
        lang === 'om'
          ? 'Password yoo xiqqaate qubee 6 ta’uu qaba (qubee 8+ cimaan ni gorfama).'
          : 'Password must be at least 6 characters (8+ strong characters recommended).'
      );
      return;
    }

    const cleanName = newAdminDisplayName.trim().slice(0, SCHEMA_LIMITS.MEMBER_FULL_NAME);
    const loginUrl = buildAdminLoginUrl(getBaseAppOrigin(), resolved.displayIdentifier);
    const roleLabel = t.roles[newAdminRole] || newAdminRole.toUpperCase();

    setGranting(true);
    try {
      let companionUid: string | undefined;
      let accountStatus: AdminLoginInviteDraft['accountStatus'] = 'role_only';
      let emailVerificationSent = false;

      if (trimmedPassword) {
        const provResult = await provisionAdminAuthAccount({
          authEmail: resolved.authEmail,
          password: trimmedPassword,
          displayName: cleanName || undefined,
          profileUsername: resolved.profileUsername,
        });
        accountStatus = provResult.status;
        companionUid = provResult.status === 'created' ? provResult.uid : undefined;
        emailVerificationSent = Boolean(provResult.emailVerificationSent);
      }

      await onGrantAdmin(resolved.authEmail, newAdminRole, companionUid);

      setPendingAdminInvite({
        authEmail: resolved.authEmail,
        displayIdentifier: resolved.displayIdentifier,
        displayName: cleanName || undefined,
        password: accountStatus === 'created' ? trimmedPassword : undefined,
        roleLabel,
        loginUrl,
        isSyntheticUsername: resolved.isSyntheticUsername,
        accountStatus,
        emailVerificationSent,
      });
      setRevealInvitePassword(false);

      setNewAdminEmail('');
      setNewAdminDisplayName('');
      setNewAdminPassword('');
      setShowNewAdminPassword(false);

      if (accountStatus === 'created') {
        setAdminSuccess(
          lang === 'om'
            ? `Akkaawuntiin Admin (${resolved.displayIdentifier}) uumamee aangoon kennameera. Odeeffannoo seenumsaa armaan gadiitti copy godhaa ergaa.`
            : `Admin account (${resolved.displayIdentifier}) created and role assigned. Copy or send the login credentials below.`
        );
      } else if (accountStatus === 'already_exists') {
        setAdminSuccess(
          lang === 'om'
            ? `Akkaawuntiin ${resolved.displayIdentifier} duraan jira ture; aangoon haaraan kennameera (password durii hin jijjiiramne).`
            : `${resolved.displayIdentifier} already exists; role granted (existing password unchanged).`
        );
      } else {
        setAdminSuccess(
          lang === 'om'
            ? `Aangoon ${roleLabel} gara ${resolved.displayIdentifier} kennameera.`
            : `${roleLabel} role granted to ${resolved.displayIdentifier}.`
        );
      }
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      if (code === 'auth/operation-not-allowed' || code === 'auth/admin-restricted-operation') {
        setAdminError(t.auth.errProviderNotEnabled);
      } else if (code === 'auth/weak-password') {
        setAdminError(
          lang === 'om'
            ? 'Password dadhabaadha. Maaloo qubee, lakkoofsa Fi mallattoo fayyadamaa.'
            : 'Password is too weak. Use a mix of letters, numbers, and symbols.'
        );
      } else {
        setAdminError(err instanceof Error ? err.message : 'Failed to grant role');
      }
    } finally {
      setGranting(false);
    }
  };

  const handleCopyAdminText = async (text: string, key: string, notice: string) => {
    try {
      await copyTextWithFallback(text);
      setCopiedInviteKey(key);
      setAdminSuccess(notice);
      window.setTimeout(() => setCopiedInviteKey((prev) => (prev === key ? null : prev)), 2200);
    } catch {
      setAdminError(lang === 'om' ? 'Copy gochuun hin danda’amne.' : 'Could not copy to clipboard.');
    }
  };

  const handleSendAdminPasswordReset = async (row: AdminRole) => {
    setAdminError(null);
    setAdminSuccess(null);
    setResettingAdminId(row.id);
    try {
      await sendAdminPasswordResetEmail(row.email);
      setAdminSuccess(
        lang === 'om'
          ? `Liinkiin password jijjiirraa gara ${row.email} ergameera.`
          : `Password reset email sent to ${row.email}.`
      );
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Failed to send password reset email.');
    } finally {
      setResettingAdminId(null);
    }
  };

  const livePreviewSettings = buildCurrentSettingsPayload();
  const hasBankContent = Boolean(bankAccountDetails.trim() || bankInfoImage);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Center & Institutional Configuration */}
        <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] p-6 space-y-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <img
                src="/assets/aistudio/loog_6003b99d.jpg"
                alt="Al-Furqaan Logo"
                className="w-9 h-9 rounded-full object-cover border border-slate-200 dark:border-[#1E293B] bg-white shrink-0"
              />
              <h3 className="text-base font-bold text-slate-900 dark:text-white truncate">
                {t.labels.centerSettings}
              </h3>
            </div>
            {savedNotice && (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">
                <Check className="w-3.5 h-3.5" />
                <span>{t.labels.savedSuccess}</span>
              </span>
            )}
          </div>

          {settingsError && (
            <div className="rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
              {settingsError}
            </div>
          )}

          <form onSubmit={(e) => void handleSaveCenter(e)} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                {lang === 'om' ? 'Maqaa Giddu-galaa' : 'Center Name'} *
              </label>
              <input
                type="text"
                required
                disabled={!isAdmin}
                maxLength={SCHEMA_LIMITS.SETTING_CENTER_NAME}
                value={centerName}
                onChange={(e) => setCenterName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-3.5 py-2 text-sm text-slate-900 dark:text-white disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-[#203B5B]"
              />
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  {t.labels.phone}
                </label>
                <input
                  type="text"
                  disabled={!isAdmin}
                  maxLength={SCHEMA_LIMITS.SETTING_PHONE}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+251 9..."
                  className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-3.5 py-2 text-sm font-mono-tabular text-slate-900 dark:text-white disabled:opacity-60"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  {t.labels.monthlyTarget}
                </label>
                <input
                  type="number"
                  min={0}
                  max={SCHEMA_LIMITS.MAX_TARGET_ETB}
                  disabled={!isAdmin}
                  value={monthlyTargetETB}
                  onChange={(e) => setMonthlyTargetETB(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-3.5 py-2 text-sm font-mono-tabular text-slate-900 dark:text-white disabled:opacity-60"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                {lang === 'om' ? 'Imeelii Giddu-galaa' : 'Center Email'}
              </label>
              <input
                type="email"
                disabled={!isAdmin}
                maxLength={SCHEMA_LIMITS.SETTING_EMAIL}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="markazalfurqan19@gmail.com"
                className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-3.5 py-2 text-sm text-slate-900 dark:text-white disabled:opacity-60"
              />
            </div>

            {/* Institutional Financial Year, Numbering & Policies (Sec. 8) */}
            <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-slate-50/70 dark:bg-[#0B1120]/60 p-4 space-y-3.5">
              <div className="text-xs font-bold text-[#14243A] dark:text-[#E7D5AC]">
                {lang === 'om'
                  ? 'Qindaa’ina Faayinaansii, Lakkoofsaa fi Imaammata'
                  : 'Financial Calendar, Reference Formats & Policies'}
              </div>

              <div className="grid sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    {lang === 'om' ? 'Bara Faayinaansii (E.C.)' : 'Financial Year (E.C.)'}
                  </label>
                  <input
                    type="number"
                    min={2010}
                    max={2050}
                    disabled={!isAdmin}
                    value={financialYear}
                    onChange={(e) => setFinancialYear(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-2.5 py-1.5 text-xs font-mono-tabular disabled:opacity-60"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    {lang === 'om' ? 'Sirna Kalaandarii' : 'Calendar System'}
                  </label>
                  <select
                    disabled={!isAdmin}
                    value={calendarSystem}
                    onChange={(e) => setCalendarSystem(e.target.value as 'ethiopian' | 'gregorian')}
                    className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-2.5 py-1.5 text-xs disabled:opacity-60"
                  >
                    <option value="ethiopian">Ethiopian (E.C.)</option>
                    <option value="gregorian">Gregorian</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    {lang === 'om' ? "Guyyaa Jalqaba Kaffaltii (20–30)" : 'Payment Window Start Day (20–30)'}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    disabled={!isAdmin}
                    value={reminderDayOfMonth}
                    onChange={(e) => setReminderDayOfMonth(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-2.5 py-1.5 text-xs font-mono-tabular disabled:opacity-60"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    {lang === 'om' ? 'Bifa Koodii Miseensaa' : 'Member ID Format'}
                  </label>
                  <input
                    type="text"
                    disabled={!isAdmin}
                    maxLength={SCHEMA_LIMITS.SETTING_FORMAT}
                    value={memberIdFormat}
                    onChange={(e) => setMemberIdFormat(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-2.5 py-1.5 text-xs font-mono-tabular disabled:opacity-60"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    {lang === 'om' ? 'Bifa Lakk. Waadaa' : 'Pledge Ref Format'}
                  </label>
                  <input
                    type="text"
                    disabled={!isAdmin}
                    maxLength={SCHEMA_LIMITS.SETTING_FORMAT}
                    value={pledgeRefFormat}
                    onChange={(e) => setPledgeRefFormat(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-2.5 py-1.5 text-xs font-mono-tabular disabled:opacity-60"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    {lang === 'om' ? 'Bifa Lakk. Nagahee' : 'Receipt Format'}
                  </label>
                  <input
                    type="text"
                    disabled={!isAdmin}
                    maxLength={SCHEMA_LIMITS.SETTING_FORMAT}
                    value={receiptFormat}
                    onChange={(e) => setReceiptFormat(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-2.5 py-1.5 text-xs font-mono-tabular disabled:opacity-60"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-3 gap-2 pt-1 text-xs">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!isAdmin}
                    checked={allowAdvancePayments}
                    onChange={(e) => setAllowAdvancePayments(e.target.checked)}
                    className="rounded border-slate-300 text-[#14243A]"
                  />
                  <span>{lang === 'om' ? 'Kaffaltii Dursaa Hayyami' : 'Allow Advance Payments'}</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!isAdmin}
                    checked={requirePaymentVerification}
                    onChange={(e) => setRequirePaymentVerification(e.target.checked)}
                    className="rounded border-slate-300 text-[#14243A]"
                  />
                  <span>{lang === 'om' ? 'Mirkaneessa Dirqama' : 'Require Verification'}</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!isAdmin}
                    checked={allowMemberSelfRegistration}
                    onChange={(e) => setAllowMemberSelfRegistration(e.target.checked)}
                    className="rounded border-slate-300 text-[#14243A]"
                  />
                  <span>{lang === 'om' ? 'Of-Galmeessuu Hayyami' : 'Allow Self-Registration'}</span>
                </label>
              </div>

              <div className="pt-1">
                <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
                  {lang === 'om' ? 'Karaalee Beeksisa Banaa' : 'Enabled Notification Channels'}
                </div>
                <div className="flex flex-wrap gap-2">
                  {ALL_CHANNELS.map((ch) => (
                    <label
                      key={ch}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-2.5 py-1 text-xs capitalize cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        disabled={!isAdmin}
                        checked={enabledChannels.includes(ch)}
                        onChange={() => toggleChannel(ch)}
                      />
                      <span>{ch}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>

            {/* Bank Information + Image Attachment */}
            <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-slate-50/70 dark:bg-[#0B1120]/60 p-4 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="block text-xs font-bold text-slate-800 dark:text-slate-200">
                  {t.labels.bankDetails}
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={!hasBankContent || exportingImage}
                    onClick={() => void handleDownloadBankPNG()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-2.5 py-1.5 text-[11px] font-semibold text-[#0B1F3A] dark:text-blue-300 hover:bg-slate-100 dark:hover:bg-[#1E293B] disabled:opacity-50 whitespace-nowrap"
                  >
                    <ImageIcon className="w-3.5 h-3.5" />
                    <span>{exportingImage ? '...' : t.labels.downloadBankImage}</span>
                  </button>
                  <button
                    type="button"
                    disabled={!hasBankContent}
                    onClick={() => setPrintModalOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F3A] hover:bg-[#132f57] dark:bg-blue-700 dark:hover:bg-blue-600 px-2.5 py-1.5 text-[11px] font-semibold text-white disabled:opacity-50 whitespace-nowrap"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>{t.labels.printBankInfo}</span>
                  </button>
                </div>
              </div>

              <textarea
                rows={3}
                disabled={!isAdmin}
                maxLength={SCHEMA_LIMITS.SETTING_BANK_DETAILS}
                value={bankAccountDetails}
                onChange={(e) => setBankAccountDetails(e.target.value)}
                placeholder="CBE: 1000... | Telebirr: +251 9... | Awash: ..."
                className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-3.5 py-2 text-sm text-slate-900 dark:text-white disabled:opacity-60"
              />

              <div className="pt-1 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      {t.labels.bankImageLabel}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {t.labels.bankImageHint}
                    </p>
                  </div>

                  {isAdmin && (
                    <div className="flex items-center gap-2 shrink-0">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*"
                        onChange={(e) => void handleSelectBankImage(e)}
                        className="hidden"
                      />
                      <button
                        type="button"
                        disabled={savingSettings}
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1E293B] disabled:opacity-60 whitespace-nowrap"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>
                          {bankInfoImage ? t.labels.changeBankImage : t.labels.uploadBankImage}
                        </span>
                      </button>
                      {bankInfoImage && (
                        <button
                          type="button"
                          disabled={savingSettings}
                          onClick={() => void handleRemoveBankImage()}
                          title={t.labels.removeBankImage}
                          aria-label={t.labels.removeBankImage}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-white dark:bg-[#0F172A] px-2.5 py-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-60 whitespace-nowrap"
                        >
                          <X className="w-3.5 h-3.5" />
                          <span>{t.labels.removeBankImage}</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {bankInfoImage && (
                  <div className="rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] p-2.5 flex justify-center">
                    <img
                      src={bankInfoImage}
                      alt={t.labels.bankImageLabel}
                      className="max-h-56 w-auto rounded-md object-contain"
                    />
                  </div>
                )}
              </div>
            </div>

            {isAdmin && (
              <div className="pt-2 flex justify-end">
                <button
                  type="submit"
                  disabled={savingSettings}
                  className="px-4 py-2 rounded-lg bg-[#14243A] hover:bg-[#203B5B] text-xs font-semibold text-white disabled:opacity-60"
                >
                  {savingSettings ? '...' : t.actions.save}
                </button>
              </div>
            )}
          </form>
        </div>

        {/* RBAC + App Install */}
        <div className="lg:col-span-5 space-y-6">
          <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] p-6 space-y-4">
            <div className="flex items-start gap-3">
              <Shield className="w-5 h-5 text-[#203B5B] dark:text-[#C6A15B] shrink-0 mt-0.5" />
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {t.labels.rbacTitle}
                </h3>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {t.labels.rbacDesc}
                </p>
              </div>
            </div>

            {isOwner ? (
              <>
                {adminError && (
                  <div className="rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                    {adminError}
                  </div>
                )}

                {adminSuccess && (
                  <div className="rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-300 flex items-start gap-2">
                    <Check className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{adminSuccess}</span>
                  </div>
                )}

                <form
                  onSubmit={(e) => void handleGrant(e)}
                  className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-slate-50/70 dark:bg-[#0B1120]/60 p-3.5 space-y-3"
                >
                  <div className="text-xs font-bold text-[#14243A] dark:text-[#E7D5AC] flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {lang === 'om'
                        ? 'Qophii Seenumsa Admin (Username / Email Fi Password)'
                        : 'Admin Login Credentials (Username / Email & Password)'}
                    </span>
                  </div>

                  <div>
                    <label
                      htmlFor="admin-login-identifier"
                      className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1"
                    >
                      {lang === 'om' ? 'Username ykn Email Admin *' : 'Admin Username or Email *'}
                    </label>
                    <input
                      id="admin-login-identifier"
                      type="text"
                      required
                      maxLength={SCHEMA_LIMITS.ADMIN_EMAIL}
                      autoComplete="off"
                      value={newAdminEmail}
                      onChange={(e) => setNewAdminEmail(e.target.value)}
                      placeholder={
                        lang === 'om'
                          ? 'admin@gmail.com ykn ahmed.admin'
                          : 'admin@gmail.com or ahmed.admin'
                      }
                      className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#203B5B]"
                    />
                    {resolvedNewAdminPreview?.valid && (
                      <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                        {lang === 'om' ? 'ID seenumsaa:' : 'Sign-in ID:'}{' '}
                        <span className="font-mono-tabular font-semibold text-[#14243A] dark:text-[#E7D5AC]">
                          {resolvedNewAdminPreview.displayIdentifier}
                        </span>
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="admin-login-name"
                      className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1"
                    >
                      {lang === 'om'
                        ? 'Maqaa Guutuu Admin (Dirqama miti)'
                        : 'Admin Display Name (Optional)'}
                    </label>
                    <input
                      id="admin-login-name"
                      type="text"
                      maxLength={SCHEMA_LIMITS.MEMBER_FULL_NAME}
                      autoComplete="off"
                      value={newAdminDisplayName}
                      onChange={(e) => setNewAdminDisplayName(e.target.value)}
                      placeholder={lang === 'om' ? 'Fkn: Ustaaz Ahmed' : 'e.g. Ustaz Ahmed'}
                      className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#203B5B]"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label
                        htmlFor="admin-login-password"
                        className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300"
                      >
                        {lang === 'om'
                          ? 'Password Seenumsaa (Iddoo Itti Guutamu)'
                          : 'Login Password'}
                      </label>
                      <button
                        type="button"
                        onClick={handleGenerateAdminPassword}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#203B5B] dark:text-[#C6A15B] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <KeyRound className="w-3 h-3" />
                        <span>{lang === 'om' ? 'Password Uumi' : 'Generate'}</span>
                      </button>
                    </div>
                    <div className="relative">
                      <input
                        id="admin-login-password"
                        type={showNewAdminPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        maxLength={64}
                        value={newAdminPassword}
                        onChange={(e) => setNewAdminPassword(e.target.value)}
                        placeholder={
                          lang === 'om'
                            ? 'Password haaraa galchaa (dirqama miti)'
                            : 'Enter login password (optional for existing account)'
                        }
                        className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] pl-3 pr-9 py-2 text-xs font-mono-tabular text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#203B5B]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewAdminPassword((prev) => !prev)}
                        aria-label={
                          showNewAdminPassword ? t.auth.hidePassword : t.auth.showPassword
                        }
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                      >
                        {showNewAdminPassword ? (
                          <EyeOff className="w-3.5 h-3.5" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                    <p className="mt-1 text-[10px] text-slate-500 dark:text-slate-400 leading-relaxed">
                      {lang === 'om'
                        ? 'Password yoo guuttan akkaawuntiin admin kallattumaan uumamee erguuf qophaa’a; daataabeezii keessatti hin kuufamu.'
                        : 'Entering a password creates the admin login right away and prepares a one-time invite card. Passwords are never saved in the database.'}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <select
                      aria-label={lang === 'om' ? 'Aangoo' : 'Role'}
                      value={newAdminRole}
                      onChange={(e) => setNewAdminRole(e.target.value as AdminRoleType)}
                      className="flex-1 min-w-[140px] rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-3 py-2 text-xs text-slate-900 dark:text-white"
                    >
                      <option value="admin">{t.roles.admin}</option>
                      <option value="finance_officer">{t.roles.finance_officer}</option>
                      <option value="auditor">{t.roles.auditor}</option>
                      <option value="owner">{t.roles.owner}</option>
                    </select>
                    <button
                      type="submit"
                      disabled={granting}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#14243A] hover:bg-[#203B5B] px-3.5 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
                    >
                      <UserPlus className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {granting
                          ? '...'
                          : newAdminPassword.trim()
                          ? lang === 'om'
                            ? 'Uumi Fi Aangoo Kenni'
                            : 'Create & Grant'
                          : t.labels.grantBtn}
                      </span>
                    </button>
                  </div>
                </form>

                {pendingAdminInvite && (() => {
                  const inviteMessage = buildAdminLoginInviteMessage({
                    lang,
                    centerName: centerSettings.centerName || t.centerDefaultName,
                    loginUrl: pendingAdminInvite.loginUrl,
                    identifier: pendingAdminInvite.displayIdentifier,
                    password: pendingAdminInvite.password,
                    roleLabel: pendingAdminInvite.roleLabel,
                    displayName: pendingAdminInvite.displayName,
                    isSyntheticUsername: pendingAdminInvite.isSyntheticUsername,
                  });
                  const shareLinks = buildAdminShareLinks(
                    inviteMessage,
                    pendingAdminInvite.loginUrl
                  );
                  return (
                    <div className="rounded-xl border border-emerald-300 dark:border-emerald-800/70 bg-emerald-50/80 dark:bg-emerald-950/30 p-4 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
                            {lang === 'om'
                              ? 'Ergaa Seenumsa Admin (Yeroo Tokko Qofa)'
                              : 'Admin Login Invite (One-Time View)'}
                          </div>
                          <p className="text-[11px] text-emerald-800/80 dark:text-emerald-300/80 mt-0.5">
                            {pendingAdminInvite.accountStatus === 'created'
                              ? lang === 'om'
                                ? 'Admin kanaaf copy godhaa ykn WhatsApp/Telegram’n ergaatii cufaa.'
                                : 'Copy or send these login details now, then close this card.'
                              : lang === 'om'
                              ? 'Liinkii seenumsaa Fi username/email admin kanaaf ergaa.'
                              : 'Share this login link and account ID with the admin.'}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setPendingAdminInvite(null);
                            setRevealInvitePassword(false);
                          }}
                          aria-label={lang === 'om' ? 'Cufi' : 'Close'}
                          className="p-1 rounded-md text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 cursor-pointer shrink-0"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="rounded-lg border border-emerald-200 dark:border-emerald-800/60 bg-white dark:bg-[#0B1120] p-3 space-y-1.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-500 dark:text-slate-400">
                            {lang === 'om' ? 'Website:' : 'Login URL:'}
                          </span>
                          <span className="font-mono-tabular text-[11px] font-medium text-slate-900 dark:text-white truncate max-w-[200px]">
                            {pendingAdminInvite.loginUrl}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-500 dark:text-slate-400">
                            {pendingAdminInvite.isSyntheticUsername
                              ? 'Username:'
                              : 'Email / Username:'}
                          </span>
                          <span className="font-mono-tabular font-semibold text-slate-900 dark:text-white truncate">
                            {pendingAdminInvite.displayIdentifier}
                          </span>
                        </div>
                        {pendingAdminInvite.password && (
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-500 dark:text-slate-400">Password:</span>
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono-tabular font-semibold text-slate-900 dark:text-white">
                                {revealInvitePassword
                                  ? pendingAdminInvite.password
                                  : '••••••••••••'}
                              </span>
                              <button
                                type="button"
                                onClick={() => setRevealInvitePassword((prev) => !prev)}
                                aria-label={
                                  revealInvitePassword
                                    ? t.auth.hidePassword
                                    : t.auth.showPassword
                                }
                                className="p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                              >
                                {revealInvitePassword ? (
                                  <EyeOff className="w-3.5 h-3.5" />
                                ) : (
                                  <Eye className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          </div>
                        )}
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-500 dark:text-slate-400">
                            {lang === 'om' ? 'Aangoo:' : 'Role:'}
                          </span>
                          <span className="font-semibold text-[#14243A] dark:text-[#E7D5AC]">
                            {pendingAdminInvite.roleLabel}
                          </span>
                        </div>
                      </div>

                      {pendingAdminInvite.emailVerificationSent && (
                        <p className="text-[11px] text-emerald-800 dark:text-emerald-300">
                          {lang === 'om'
                            ? 'Imeelii mirkaneessaa gara admin kanaa ergameera.'
                            : 'A verification email has also been sent to this address.'}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            void handleCopyAdminText(
                              inviteMessage,
                              'pending-invite',
                              lang === 'om'
                                ? 'Ergaan seenumsaa admin copy ta’eera.'
                                : 'Admin login invite copied.'
                            )
                          }
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#14243A] hover:bg-[#203B5B] px-3 py-1.5 text-[11px] font-semibold text-white whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          {copiedInviteKey === 'pending-invite' ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          <span>{lang === 'om' ? 'Copy Ergaa' : 'Copy Invite'}</span>
                        </button>
                        <a
                          href={shareLinks.whatsappUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 text-[11px] font-semibold text-white whitespace-nowrap shrink-0"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          <span>WhatsApp</span>
                        </a>
                        <a
                          href={shareLinks.telegramUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 px-3 py-1.5 text-[11px] font-semibold text-white whitespace-nowrap shrink-0"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>Telegram</span>
                        </a>
                        <a
                          href={shareLinks.smsUrl}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] hover:bg-slate-50 dark:hover:bg-[#1E293B] px-3 py-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0"
                        >
                          <span>SMS</span>
                        </a>
                      </div>
                    </div>
                  );
                })()}

                <div className="divide-y divide-slate-100 dark:divide-[#1E293B] border-t border-slate-100 dark:border-[#1E293B] pt-2">
                  {visibleAdmins.length === 0 ? (
                    <div className="py-4 text-xs text-slate-500 dark:text-slate-400">
                      {lang === 'om'
                        ? 'Hojjettoonni aangoo qaban hin galmoofne.'
                        : 'No additional staff roles assigned yet.'}
                    </div>
                  ) : (
                    visibleAdmins.map((a) => {
                      const displayId = formatAccountIdentifier(a.email);
                      const isSynthetic = isSyntheticUsernameEmail(a.email);
                      const roleLabel = t.roles[a.role] || a.role.toUpperCase();
                      const rowLoginUrl = buildAdminLoginUrl(getBaseAppOrigin(), displayId);
                      const rowInviteMsg = buildAdminLoginInviteMessage({
                        lang,
                        centerName: centerSettings.centerName || t.centerDefaultName,
                        loginUrl: rowLoginUrl,
                        identifier: displayId,
                        roleLabel,
                        isSyntheticUsername: isSynthetic,
                      });
                      return (
                        <div
                          key={a.id}
                          className="py-2.5 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 dark:text-white truncate">
                              {displayId}
                            </div>
                            <div className="flex items-center gap-1.5 mt-0.5">
                              <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#1E293B] text-[10px] font-semibold text-[#14243A] dark:text-[#E7D5AC]">
                                {roleLabel}
                              </span>
                              <span className="text-[10px] text-slate-400 truncate">
                                · {formatAccountIdentifier(a.grantedBy)}
                              </span>
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                void handleCopyAdminText(
                                  rowInviteMsg,
                                  `row-${a.id}`,
                                  lang === 'om'
                                    ? `Liinkiin seenumsaa ${displayId} copy ta’eera.`
                                    : `Login link for ${displayId} copied.`
                                )
                              }
                              title={
                                lang === 'om' ? 'Liinkii Seenumsaa Copy Godhi' : 'Copy Login Link'
                              }
                              aria-label={
                                lang === 'om' ? 'Liinkii Seenumsaa Copy Godhi' : 'Copy Login Link'
                              }
                              className="p-1.5 rounded-md text-slate-500 hover:text-[#14243A] dark:hover:text-[#E7D5AC] hover:bg-slate-100 dark:hover:bg-[#1E293B] cursor-pointer"
                            >
                              {copiedInviteKey === `row-${a.id}` ? (
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                            {!isSynthetic && (
                              <button
                                type="button"
                                disabled={resettingAdminId === a.id}
                                onClick={() => void handleSendAdminPasswordReset(a)}
                                title={
                                  lang === 'om'
                                    ? 'Liinkii Password Jijjiirraa Ergi'
                                    : 'Send Password Reset Email'
                                }
                                aria-label={
                                  lang === 'om'
                                    ? 'Liinkii Password Jijjiirraa Ergi'
                                    : 'Send Password Reset Email'
                                }
                                className="p-1.5 rounded-md text-slate-500 hover:text-blue-700 dark:hover:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 disabled:opacity-50 cursor-pointer"
                              >
                                <Mail className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {a.email !== currentUserEmail && (
                              <button
                                type="button"
                                onClick={() => void onRevokeAdmin(a.id)}
                                title={lang === 'om' ? 'Aangoo Haqi' : 'Revoke Role'}
                                aria-label={lang === 'om' ? 'Aangoo Haqi' : 'Revoke Role'}
                                className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </>
            ) : (
              <div className="rounded-lg bg-slate-50 dark:bg-[#0B1120] p-3 text-xs text-slate-600 dark:text-slate-400">
                {lang === 'om'
                  ? `Sadarkaa aangoo keessan: ${userRoleLabel || (isAdmin ? t.roles.admin : t.roles.recorder)}`
                  : `Your access level: ${userRoleLabel || (isAdmin ? t.roles.admin : t.roles.recorder)}`}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] p-6 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              PWA · {t.actions.installApp}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {lang === 'om'
                ? 'Bilbila ykn kompiitara irratti akka appii dhaabbataatti fe’achuun saffisaan fayyadamaa.'
                : 'Install Al-Furqaan to your home screen for quick standalone access and offline resilience.'}
            </p>
            <PWAInstallButton label={t.actions.installApp} />
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <FileCode2 className="w-5 h-5 text-[#203B5B] dark:text-[#C6A15B] shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    {t.websiteCode.title}
                  </h3>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    {t.websiteCode.subtitle}
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center rounded-md bg-slate-100 dark:bg-[#1E293B] px-2 py-0.5 text-[10px] font-bold text-[#14243A] dark:text-[#E7D5AC] whitespace-nowrap shrink-0">
                {t.websiteCode.autoBadge}
              </span>
            </div>

            {sourceBundle && (
              <div className="grid grid-cols-3 gap-2 rounded-lg border border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0B1120] p-3 text-xs">
                <div>
                  <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                    {t.websiteCode.filesCountLabel}
                  </div>
                  <div className="font-bold font-mono-tabular text-slate-900 dark:text-white">
                    {sourceBundle.fileCount}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                    {t.websiteCode.totalSizeLabel}
                  </div>
                  <div className="font-bold font-mono-tabular text-slate-900 dark:text-white">
                    {formatSourceByteSize(sourceBundle.totalBytes)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                    {t.websiteCode.generatedAtLabel}
                  </div>
                  <div className="font-bold font-mono-tabular text-slate-900 dark:text-white truncate">
                    {sourceBundle.generatedAtIso.slice(0, 10)}
                  </div>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={loadingSourceBundle}
                onClick={() => void handleDownloadFullCodeZip()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#14243A] hover:bg-[#203B5B] px-3 py-2 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
              >
                <FileArchive className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {loadingSourceBundle
                    ? t.websiteCode.generatingLabel
                    : t.websiteCode.downloadZipBtn}
                </span>
              </button>

              <button
                type="button"
                disabled={loadingSourceBundle}
                onClick={() => void handleDownloadFunctionalInstaller()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] hover:bg-slate-50 dark:hover:bg-[#1E293B] px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
              >
                <Terminal className="w-3.5 h-3.5 shrink-0" />
                <span>{t.websiteCode.downloadInstallerBtn}</span>
              </button>

              <button
                type="button"
                disabled={loadingSourceBundle}
                onClick={() => void handleDownloadFullCodeText()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] hover:bg-slate-50 dark:hover:bg-[#1E293B] px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                <span>{t.websiteCode.downloadTextBtn}</span>
              </button>

              <button
                type="button"
                disabled={loadingSourceBundle}
                onClick={() => void handleCopyFullCode()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] hover:bg-slate-50 dark:hover:bg-[#1E293B] px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5 shrink-0" />
                <span>{t.websiteCode.copyFullCodeBtn}</span>
              </button>

              <button
                type="button"
                disabled={loadingSourceBundle}
                onClick={() => void handleToggleManifest()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0B1120] hover:bg-slate-100 dark:hover:bg-[#1E293B] px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
              >
                <FolderTree className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {showSourceManifest
                    ? t.websiteCode.hideFilesBtn
                    : t.websiteCode.inspectFilesBtn}
                </span>
              </button>
            </div>

            {sourceError && (
              <div className="rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs font-medium text-rose-700 dark:text-rose-300">
                {t.websiteCode.errorPrefix} {sourceError}
              </div>
            )}

            {sourceNotice && (
              <div className="rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 text-xs font-medium text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{sourceNotice}</span>
              </div>
            )}

            <p className="text-[11px] text-slate-400 dark:text-slate-500">
              {t.websiteCode.securityNote}
            </p>

            {showSourceManifest && sourceBundle && (
              <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-[#1E293B]">
                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  {t.websiteCode.clickFileHint}
                </p>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={sourceFileSearch}
                    onChange={(e) => setSourceFileSearch(e.target.value)}
                    placeholder={t.websiteCode.searchFilesPlaceholder}
                    className="w-full rounded-lg border border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0B1120] pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 dark:divide-[#1E293B] rounded-lg border border-slate-200 dark:border-[#1E293B]">
                  {filteredSourceFiles.map((file) => {
                    const isSelected = selectedSourceFile?.path === file.path;
                    return (
                      <button
                        key={file.path}
                        type="button"
                        onClick={() => setSelectedSourceFile(file)}
                        className={`w-full text-left px-3 py-1.5 flex items-center justify-between gap-2 text-[11px] transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-slate-100 dark:bg-[#1E293B] font-semibold text-[#14243A] dark:text-[#E7D5AC]'
                            : 'bg-white dark:bg-[#0B1120]/60 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1E293B]/50'
                        }`}
                      >
                        <span className="font-mono-tabular truncate">{file.path}</span>
                        <span className="font-mono-tabular text-slate-400 shrink-0">
                          {formatSourceByteSize(file.bytes)}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {selectedSourceFile && (
                  <div className="rounded-lg border border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0B1120] overflow-hidden">
                    <div className="px-3 py-2 border-b border-slate-200 dark:border-[#1E293B] flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-[#0F172A]">
                      <span className="font-mono-tabular text-[11px] font-bold text-slate-800 dark:text-slate-100 truncate">
                        {selectedSourceFile.path} ({formatSourceByteSize(selectedSourceFile.bytes)})
                      </span>
                      <div className="flex items-center gap-1.5">
                        {selectedSourceFile.encoding !== 'base64' && (
                          <button
                            type="button"
                            onClick={() => void handleCopySingleFile(selectedSourceFile)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-[#1E293B] px-2 py-1 text-[10px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1E293B] whitespace-nowrap cursor-pointer"
                          >
                            <Copy className="w-3 h-3" />
                            <span>{t.websiteCode.copyFileBtn}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => downloadSingleSourceFile(selectedSourceFile)}
                          className="inline-flex items-center gap-1 rounded-md bg-[#14243A] hover:bg-[#203B5B] px-2 py-1 text-[10px] font-semibold text-white whitespace-nowrap cursor-pointer"
                        >
                          <Download className="w-3 h-3" />
                          <span>{t.websiteCode.downloadFileBtn}</span>
                        </button>
                      </div>
                    </div>
                    {selectedSourceFile.encoding === 'base64' ? (
                      <div className="p-3 text-[11px] text-slate-500 dark:text-slate-400">
                        {t.websiteCode.binaryAssetNote}
                      </div>
                    ) : (
                      <pre className="p-3 max-h-60 overflow-auto text-[11px] leading-relaxed font-mono-tabular text-slate-800 dark:text-slate-200 whitespace-pre">
                        {selectedSourceFile.content}
                      </pre>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Accountability Audit Log */}
      <section className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] overflow-hidden">
        <div className="p-6 border-b border-slate-200 dark:border-[#1E293B] flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-start gap-3">
            <ClipboardList className="w-5 h-5 text-[#203B5B] dark:text-[#C6A15B] shrink-0 mt-0.5" />
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {t.auditLog.title}
              </h3>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {t.auditLog.subtitle}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[200px] flex-1 sm:flex-initial">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                aria-label={t.auditLog.searchPlaceholder}
                value={auditSearch}
                onChange={(e) => setAuditSearch(e.target.value)}
                placeholder={t.auditLog.searchPlaceholder}
                className="w-full rounded-lg border border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0B1120] pl-8 pr-7 py-1.5 text-xs text-slate-900 dark:text-white"
              />
              {auditSearch && (
                <button
                  type="button"
                  onClick={() => setAuditSearch('')}
                  aria-label="Clear audit search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-white"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#0B1120]">
              {(
                [
                  'all',
                  'member',
                  'pledge',
                  'obligation',
                  'contribution',
                  'notification',
                  'admin',
                  'settings',
                ] as const
              ).map((typeKey) => (
                <button
                  key={typeKey}
                  type="button"
                  onClick={() => setAuditTypeFilter(typeKey)}
                  className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                    auditTypeFilter === typeKey
                      ? 'bg-white dark:bg-[#1E293B] text-[#14243A] dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {typeKey === 'all' ? t.auditLog.allTypes : t.auditLog.targetTypes[typeKey]}
                </button>
              ))}
            </div>
          </div>
        </div>

        {filteredAuditLogs.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500 dark:text-slate-400">
            {t.auditLog.empty}
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-[#0B1120]">
                <tr className="border-b border-slate-200 dark:border-[#1E293B] text-xs font-semibold text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-4 whitespace-nowrap">{t.auditLog.time}</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">{t.auditLog.actionCol}</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">{t.auditLog.target}</th>
                  <th className="py-2.5 px-4">{t.auditLog.details}</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">{t.auditLog.actor}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#1E293B]/80 text-xs">
                {filteredAuditLogs.map((log) => (
                  <tr
                    key={log.id}
                    className="hover:bg-slate-50/70 dark:hover:bg-[#1E293B]/40 transition-colors"
                  >
                    <td className="py-2.5 px-4 font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {formatEthiopianDate(log.createdAt, { includeTime: true })}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <span
                        className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                          ACTION_BADGE_STYLES[log.action] ||
                          'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        {t.auditLog.actions[log.action] || log.action}
                      </span>
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="font-semibold text-slate-900 dark:text-white">
                        {log.targetLabel}
                      </div>
                      <div className="font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400">
                        {log.targetId}
                      </div>
                    </td>
                    <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300 max-w-xs">
                      {log.details || '—'}
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-slate-800 dark:text-slate-200">
                        {log.actorName || log.actorEmail}
                      </div>
                      {log.actorName && log.actorName !== log.actorEmail && (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {log.actorEmail}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <BankInfoPrintModal
        isOpen={printModalOpen}
        centerSettings={livePreviewSettings}
        lang={lang}
        onClose={() => setPrintModalOpen(false)}
      />
    </div>
  );
};
