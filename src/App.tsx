import React, { useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signOut, User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  DocumentReference,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  WriteBatch,
} from 'firebase/firestore';
import {
  AlertTriangle,
  Award,
  BarChart3,
  Bell,
  BellRing,
  Calendar,
  CalendarCheck2,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Coins,
  CreditCard,
  Eye,
  GitCommitHorizontal,
  HelpCircle,
  IdCard,
  Landmark,
  LayoutDashboard,
  Link2,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Settings,
  Trash2,
  UserPlus,
  Users,
  Wallet,
  WifiOff,
  X,
} from 'lucide-react';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import {
  AdminRole,
  AdminRoleType,
  AppNotification,
  AuditAction,
  AuditLog,
  AuditTargetType,
  CenterSetting,
  Contribution,
  ContributionStatus,
  ETHIOPIAN_MONTHS,
  HARDCODED_OWNER_EMAILS,
  Member,
  MonthlyObligation,
  MonthlyPledge,
  PledgeChangeType,
  PledgeHistoryEntry,
  PledgeStatus,
  PublicRegistration,
  QuickFillMemberUpdate,
  SCHEMA_LIMITS,
  SignInRoleChoice,
  UserAccountType,
  formatETB,
  getCurrentEthiopianDate,
  sanitizeDocId,
} from './types';
import { formatAccountIdentifier } from './utils/authUsername';
import { Language, TRANSLATIONS } from './i18n';
import {
  CURRENCY_STORAGE_KEY,
  DisplayCurrency,
  ETB_PER_USD,
} from './utils/currency';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { useOfflineSyncQueue } from './hooks/useOfflineSyncQueue';
import { OfflineQueuedContributionPayload } from './utils/offlineSyncQueue';
import { useWorkspaceAutoSync } from './hooks/useWorkspaceAutoSync';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthGate } from './components/AuthGate';
import { AppTheme, ThemeSwitcher } from './components/ThemeSwitcher';
import { PWAInstallButton } from './components/PWAInstallButton';
import { AppRefreshButton } from './components/AppRefreshButton';
import { DashboardView } from './components/DashboardView';
import { MembersView } from './components/MembersView';
import { MonthlyPledgesView } from './components/MonthlyPledgesView';
import { PledgeTimelineView } from './components/PledgeTimelineView';
import { MonthlyCollectionsView } from './components/MonthlyCollectionsView';
import { ContributionsView } from './components/ContributionsView';
import { ReportsView } from './components/ReportsView';
import { MemberIdCardReportView } from './components/MemberIdCardReportView';
import { NotificationsView } from './components/NotificationsView';
import { SettingsView } from './components/SettingsView';
import { HelpView } from './components/HelpView';
import { PublicVerificationView } from './components/PublicVerificationView';
import {
  applyDynamicLinkPreviewMeta,
  detectShareLinkKindFromSearch,
} from './utils/linkPreviewMeta';
import { MemberModal, MemberSaveReceipt } from './components/MemberModal';
import { PledgeModal, SavePledgePayload } from './components/PledgeModal';
import { ContributionModal } from './components/ContributionModal';
import { QrBadgeScannerModal } from './components/QrBadgeScannerModal';
import { NewMemberInput } from './utils/csvImport';
import {
  buildMemberNotesFromPublicReg,
  buildPublicRegistrationPayload,
} from './utils/publicRegistration';
import {
  buildObligationDocId,
  computeBankTransferMigrationPlan,
  computeMemberCodeResequencePlan,
  computeMemberPeriodObligation,
  computeMonthlyCollectionSummary,
  extractMemberCodeSequence,
  findDuplicateMember,
  formatMemberCode,
  generateNextReceiptNumber,
  getEthiopianMonthIndex,
  getHighestMemberCodeSequence,
  getNextAvailableMemberCode,
  isPeriodCoveredByPledge,
} from './utils/financeEngine';
import {
  DesktopAlertsConfig,
  DesktopNotificationPermissionState,
  detectNewHighValuePendingPayments,
  getDesktopNotificationPermission,
  loadDesktopAlertsConfig,
  requestDesktopNotificationPermission,
  saveDesktopAlertsConfig,
  triggerHighValuePendingDesktopNotification,
  triggerTestDesktopNotification,
} from './utils/desktopNotifications';
import { parseMemberRegistrationToken } from './utils/registrationLink';
import {
  detectAutomaticTelegramIdentity,
  loadOperatorSocialContact,
  saveOperatorSocialContact,
} from './utils/telegramAuth';
import { CbePaymentLinkParams, parseCbePaymentLinkParams } from './utils/paymentLink';
import {
  buildMemberLivePassDoc,
  computeLivePassFingerprint,
  syncMemberLivePassesBatch,
} from './utils/memberLivePass';
import { computeMemberSummaryRows } from './utils/pdfGenerator';

type ActiveTab =
  | 'dashboard'
  | 'members'
  | 'pledges'
  | 'timeline'
  | 'collections'
  | 'contributions'
  | 'reports'
  | 'memberCards'
  | 'notifications'
  | 'settings'
  | 'help';

type ResolvedUserRole = AdminRoleType | 'member';

function AppContent() {
  const [user, setUser] = useState<User | null>(null);
  const [userDisplayNameOverride, setUserDisplayNameOverride] = useState<string>('');
  const [userTelegramOverride, setUserTelegramOverride] = useState<string>('');
  const [userWhatsappOverride, setUserWhatsappOverride] = useState<string>('');
  const [userAccountType, setUserAccountType] = useState<UserAccountType>('member');
  const [userOrganizationName, setUserOrganizationName] = useState<string>('');
  const [userProfileEmail, setUserProfileEmail] = useState<string>('');
  const [preferredSignInRole, setPreferredSignInRole] = useState<SignInRoleChoice | null>(null);
  const [pendingPostSignupMemberReg, setPendingPostSignupMemberReg] = useState<boolean>(false);
  const [pendingGuestMemberDraft, setPendingGuestMemberDraft] = useState<{
    data: Omit<Member, 'id' | 'halqa' | 'createdBy' | 'createdByEmail' | 'createdAt' | 'updatedAt'>;
    options?: { isAutoCode?: boolean };
  } | null>(null);
  const [guestAuthStepOpen, setGuestAuthStepOpen] = useState<boolean>(false);
  const savingGuestDraftRef = useRef<boolean>(false);
  const [staffRoleMismatchBanner, setStaffRoleMismatchBanner] = useState<boolean>(false);
  const [authReady, setAuthReady] = useState(false);

  const [roleResolved, setRoleResolved] = useState(false);
  const [userRole, setUserRole] = useState<ResolvedUserRole>('member');

  const [members, setMembers] = useState<Member[]>([]);
  const [publicRegistrations, setPublicRegistrations] = useState<PublicRegistration[]>([]);
  const [pledges, setPledges] = useState<MonthlyPledge[]>([]);
  const [pledgeHistory, setPledgeHistory] = useState<PledgeHistoryEntry[]>([]);
  const [obligations, setObligations] = useState<MonthlyObligation[]>([]);
  const [contributions, setContributions] = useState<Contribution[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [admins, setAdmins] = useState<AdminRole[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [memberSequence, setMemberSequence] = useState<number>(0);
  const [membersServerSynced, setMembersServerSynced] = useState<boolean>(false);
  const [counterServerSynced, setCounterServerSynced] = useState<boolean>(false);
  const [dataLoading, setDataLoading] = useState(true);
  const [serverSyncReady, setServerSyncReady] = useState(false);
  const autoBankMigrationStartedRef = useRef(false);

  const [lang, setLang] = useState<Language>(() => {
    const saved = localStorage.getItem('alfurqaan_lang');
    return saved === 'en' ? 'en' : 'om';
  });
  const [themeMode, setThemeMode] = useState<AppTheme>(() => {
    const saved =
      localStorage.getItem('ALFURQAN_theme') || localStorage.getItem('alfurqaan_theme');
    if (saved === 'deep-blue-emerald') return 'deep-blue-emerald';
    if (saved === 'dark') return 'dark';
    return 'light';
  });
  const [currencyMode, setCurrencyMode] = useState<DisplayCurrency>(() => {
    const saved = localStorage.getItem(CURRENCY_STORAGE_KEY);
    return saved === 'USD' ? 'USD' : 'ETB';
  });
  const [previewRole, setPreviewRole] = useState<ResolvedUserRole | null>(null);
  const [queueBannerNotice, setQueueBannerNotice] = useState<string | null>(null);
  const [desktopAlertsConfig, setDesktopAlertsConfig] = useState<DesktopAlertsConfig>(() =>
    loadDesktopAlertsConfig()
  );
  const [notificationPermission, setNotificationPermission] =
    useState<DesktopNotificationPermissionState>(() => getDesktopNotificationPermission());
  const [highValuePendingBanner, setHighValuePendingBanner] = useState<Contribution | null>(null);
  const prevContributionsRef = useRef<Contribution[]>([]);
  const seenHighValuePendingIdsRef = useRef<Set<string>>(new Set());
  const contribAlertsHydratedRef = useRef<boolean>(false);

  const [centerSettings, setCenterSettings] = useState<CenterSetting>(() => ({
    centerName: TRANSLATIONS.om.centerDefaultName,
    phone: '',
    email: 'markazalfurqan19@gmail.com',
    bankAccountDetails: '',
    bankInfoImage: '',
    monthlyTargetETB: 50000,
    defaultCurrency: 'ETB',
    financialYear: getCurrentEthiopianDate().year,
    calendarSystem: 'ethiopian',
    memberIdFormat: 'ALF-M-###',
    pledgeRefFormat: 'ALF-PLG-####',
    receiptFormat: 'ALF-REC-{YYYY}-####',
    reminderDayOfMonth: 20,
    enabledChannels: ['website', 'whatsapp', 'telegram', 'email'],
    allowAdvancePayments: true,
    requirePaymentVerification: false,
    allowMemberSelfRegistration: false,
  }));

  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    return localStorage.getItem('alfurqaan_sidebar_collapsed') === 'true';
  });
  const [activeEthMonth, setActiveEthMonth] = useState<string>(
    () => getCurrentEthiopianDate().month
  );
  const [activeEthYear, setActiveEthYear] = useState<number>(
    () => getCurrentEthiopianDate().year
  );
  const [globalSearch, setGlobalSearch] = useState('');
  const [searchDropdownOpen, setSearchDropdownOpen] = useState(false);
  const [contributionsStatusHint, setContributionsStatusHint] = useState<
    'all' | ContributionStatus | undefined
  >(undefined);
  const [subNavStyle, setSubNavStyle] = useState<'underline' | 'segmented'>(() => {
    return localStorage.getItem('alfurqaan_subnav_style') === 'segmented'
      ? 'segmented'
      : 'underline';
  });
  const [openNavGroups, setOpenNavGroups] = useState<Record<string, boolean>>({
    members_group: true,
    finance_group: false,
    reports_group: false,
  });
  const [railFlyoutGroup, setRailFlyoutGroup] = useState<string | null>(null);
  const [quickScannerOpen, setQuickScannerOpen] = useState(false);
  const [payLinkParams, setPayLinkParams] = useState<CbePaymentLinkParams | null>(() => {
    if (typeof window === 'undefined') return null;
    return parseCbePaymentLinkParams(window.location.search);
  });
  const [verifyToken, setVerifyToken] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    if (params.get('register') || params.get('reg')) return null;
    const v = params.get('verify');
    if (v) return v;
    if (parseCbePaymentLinkParams(window.location.search)) return 'pay';
    if (params.get('portal') === '1') return 'portal';
    return null;
  });
  const [registerToken, setRegisterToken] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    return params.get('register') || params.get('reg');
  });
  const handledRegisterTokenRef = useRef<string | null>(null);
  const parsedRegistrationInvite = useMemo(
    () => (registerToken ? parseMemberRegistrationToken(registerToken) : null),
    [registerToken]
  );

  // Modals
  const [memberModalOpen, setMemberModalOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<Member | null>(null);

  const [pledgeModalOpen, setPledgeModalOpen] = useState(false);
  const [editingPledge, setEditingPledge] = useState<MonthlyPledge | null>(null);
  const [preselectedPledgeMember, setPreselectedPledgeMember] = useState<Member | null>(null);

  const [contributionModalOpen, setContributionModalOpen] = useState(false);
  const [editingContribution, setEditingContribution] = useState<Contribution | null>(null);
  const [preselectedMember, setPreselectedMember] = useState<Member | null>(null);
  const [preselectedPeriod, setPreselectedPeriod] = useState<{
    month: string;
    year: number;
    amountETB?: number;
  } | null>(null);

  const isOnline = useOnlineStatus();
  const workspaceSync = useWorkspaceAutoSync({
    members,
    pledges,
    pledgeHistory,
    obligations,
    contributions,
    centerSettings,
    ethiopianYear: getCurrentEthiopianDate().year,
    dataLoading,
  });
  const t = TRANSLATIONS[lang];

  // Real Server-Resolved RBAC Flags (never escalated by UI preview)
  const roleRankMap: Record<ResolvedUserRole, number> = {
    owner: 4,
    admin: 3,
    finance_officer: 2,
    auditor: 1,
    member: 0,
  };
  const realIsOwner = userRole === 'owner';
  const realIsAdmin = userRole === 'owner' || userRole === 'admin';
  const realIsFinanceOfficer = realIsAdmin || userRole === 'finance_officer';
  const realIsAuditor = realIsFinanceOfficer || userRole === 'auditor';
  const realIsReadOnly = userRole === 'auditor';

  // Live Workbench Preview Role (strictly clamped <= verified server userRole)
  const effectiveViewRole: ResolvedUserRole =
    previewRole && roleRankMap[previewRole] <= roleRankMap[userRole]
      ? previewRole
      : userRole;
  const allowedPreviewRoles: ResolvedUserRole[] = (
    ['owner', 'admin', 'finance_officer', 'auditor'] as ResolvedUserRole[]
  ).filter((candidate) => roleRankMap[candidate] <= roleRankMap[userRole]);

  // Derived View RBAC Flags
  const isOwner = effectiveViewRole === 'owner';
  const isAdmin = effectiveViewRole === 'owner' || effectiveViewRole === 'admin';
  const isFinanceOfficer = isAdmin || effectiveViewRole === 'finance_officer';
  const isAuditor = isFinanceOfficer || effectiveViewRole === 'auditor';
  const isReadOnly = effectiveViewRole === 'auditor';
  const canWrite = !isReadOnly && !realIsReadOnly;
  const canManageFinance = isFinanceOfficer && realIsFinanceOfficer;
  const canDelete = isAdmin && realIsAdmin;
  const canEditContributionRecord = (c: Contribution): boolean =>
    canManageFinance ||
    (canWrite && Boolean(user) && c.recordedBy === user?.uid && c.status === 'pending');

  useEffect(() => {
    localStorage.setItem('alfurqaan_lang', lang);
  }, [lang]);

  useEffect(() => {
    localStorage.setItem(CURRENCY_STORAGE_KEY, currencyMode);
  }, [currencyMode]);

  useEffect(() => {
    localStorage.setItem('alfurqaan_sidebar_collapsed', String(sidebarCollapsed));
    if (!sidebarCollapsed) {
      setRailFlyoutGroup(null);
    }
  }, [sidebarCollapsed]);

  useEffect(() => {
    localStorage.setItem('alfurqaan_subnav_style', subNavStyle);
  }, [subNavStyle]);

  useEffect(() => {
    if (activeTab === 'members' || activeTab === 'pledges' || activeTab === 'timeline') {
      setOpenNavGroups((prev) => (prev.members_group ? prev : { ...prev, members_group: true }));
    } else if (activeTab === 'collections' || activeTab === 'contributions') {
      setOpenNavGroups((prev) => (prev.finance_group ? prev : { ...prev, finance_group: true }));
    } else if (activeTab === 'reports' || activeTab === 'memberCards') {
      setOpenNavGroups((prev) => (prev.reports_group ? prev : { ...prev, reports_group: true }));
    }
  }, [activeTab]);

  useEffect(() => {
    const onPopState = () => {
      const params = new URLSearchParams(window.location.search);
      const parsedPay = parseCbePaymentLinkParams(window.location.search);
      setPayLinkParams(parsedPay);
      const nextVerify = params.get('verify');
      const nextReg = params.get('register') || params.get('reg');
      if (nextReg) {
        setVerifyToken(null);
        setRegisterToken(nextReg);
      } else {
        setVerifyToken(nextVerify || (parsedPay ? 'pay' : params.get('portal') === '1' ? 'portal' : null));
        setRegisterToken(null);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const clearRegisterQueryParam = () => {
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      let changed = false;
      if (url.searchParams.has('register')) {
        url.searchParams.delete('register');
        changed = true;
      }
      if (url.searchParams.has('reg')) {
        url.searchParams.delete('reg');
        changed = true;
      }
      if (changed) {
        window.history.replaceState({}, '', url.pathname + url.search + url.hash);
      }
    }
    setRegisterToken(null);
    setGuestAuthStepOpen(false);
    setPendingGuestMemberDraft(null);
    handledRegisterTokenRef.current = null;
  };

  useEffect(() => {
    if (
      authReady &&
      user &&
      !verifyToken &&
      registerToken &&
      handledRegisterTokenRef.current !== registerToken &&
      !pendingGuestMemberDraft
    ) {
      handledRegisterTokenRef.current = registerToken;
      setActiveTab('members');
      setEditingMember(null);
      setMemberModalOpen(true);
    } else if (
      authReady &&
      user &&
      roleResolved &&
      !dataLoading &&
      !verifyToken &&
      !isAuditor &&
      pendingPostSignupMemberReg &&
      !pendingGuestMemberDraft &&
      members.length === 0
    ) {
      setPendingPostSignupMemberReg(false);
      setActiveTab('members');
      setEditingMember(null);
      setMemberModalOpen(true);
    }
  }, [
    authReady,
    user,
    roleResolved,
    dataLoading,
    registerToken,
    verifyToken,
    isAuditor,
    pendingPostSignupMemberReg,
    pendingGuestMemberDraft,
    members.length,
  ]);

  useEffect(() => {
    const root = document.documentElement;
    const isDarkTheme = themeMode === 'dark';
    root.setAttribute('data-theme', themeMode);
    if (isDarkTheme) {
      root.classList.add('dark');
      root.style.colorScheme = 'dark';
    } else {
      root.classList.remove('dark');
      root.style.colorScheme = 'light';
    }
    localStorage.setItem('ALFURQAN_theme', themeMode);
    localStorage.setItem('alfurqaan_theme', themeMode);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      const computedBg = getComputedStyle(root).getPropertyValue('--alf-bg').trim();
      if (computedBg) {
        metaTheme.setAttribute('content', computedBg);
      }
    }
  }, [themeMode]);

  useEffect(() => {
    const detectedFromUrl = detectShareLinkKindFromSearch(window.location.search);
    const kind = detectedFromUrl === 'receipt'
      ? 'receipt'
      : verifyToken === 'pay'
        ? 'payment'
        : verifyToken === 'portal'
          ? 'portal'
          : verifyToken
            ? 'id_report'
            : registerToken
              ? 'register'
              : detectedFromUrl;
    applyDynamicLinkPreviewMeta(kind, lang);
  }, [verifyToken, registerToken, lang]);

  // 1. Auth Listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      if (!firebaseUser) {
        setUserDisplayNameOverride('');
        setUserTelegramOverride('');
        setUserWhatsappOverride('');
        setUserAccountType('member');
        setUserOrganizationName('');
        setUserProfileEmail('');
        setPreferredSignInRole(null);
        setPreviewRole(null);
        setPendingPostSignupMemberReg(false);
        setStaffRoleMismatchBanner(false);
        setRoleResolved(false);
        setUserRole('member');
        setMembers([]);
        setPublicRegistrations([]);
        setPledges([]);
        setPledgeHistory([]);
        setObligations([]);
        setContributions([]);
        setNotifications([]);
        setAdmins([]);
        setAuditLogs([]);
        setMemberSequence(0);
        setMembersServerSynced(false);
        setCounterServerSynced(false);
        setServerSyncReady(false);
        autoBankMigrationStartedRef.current = false;
        contribAlertsHydratedRef.current = false;
        prevContributionsRef.current = [];
        seenHighValuePendingIdsRef.current = new Set();
        setHighValuePendingBanner(null);
        handledRegisterTokenRef.current = null;
      }
    });
    return () => unsub();
  }, []);

  // 2. Role Resolution (runs once auth is ready and user is signed in)
  useEffect(() => {
    if (!authReady || !user) return;
    const currentUser = user;
    let active = true;
    const email = (currentUser.email || '').toLowerCase();

    async function checkRoles() {
      const hardcoded = (HARDCODED_OWNER_EMAILS as readonly string[]).includes(email);
      if (hardcoded) {
        if (active) {
          setUserRole('owner');
          setRoleResolved(true);
        }
        return;
      }

      try {
        const byEmailSnap = email ? await getDoc(doc(db, 'admins', email)) : null;
        const byUidSnap = await getDoc(doc(db, 'admins', currentUser.uid));
        const roleData =
          (byEmailSnap?.exists() ? (byEmailSnap.data() as AdminRole) : null) ||
          (byUidSnap.exists() ? (byUidSnap.data() as AdminRole) : null);

        try {
          const userProfileSnap = await getDoc(doc(db, 'users', currentUser.uid));
          const detectedTg = detectAutomaticTelegramIdentity();
          const savedOperatorSocial = loadOperatorSocialContact(currentUser.uid);
          if (active && userProfileSnap.exists()) {
            const profileData = userProfileSnap.data() as {
              displayName?: string;
              accountType?: UserAccountType;
              organizationName?: string;
              email?: string;
              telegramUsername?: string;
              whatsappPhone?: string;
            };
            if (!currentUser.displayName && profileData.displayName) {
              setUserDisplayNameOverride(profileData.displayName);
            }
            if (profileData.accountType) {
              setUserAccountType(profileData.accountType);
            }
            if (profileData.organizationName) {
              setUserOrganizationName(profileData.organizationName);
            }
            if (profileData.email) {
              setUserProfileEmail(profileData.email);
            }
            if (profileData.telegramUsername) {
              setUserTelegramOverride(profileData.telegramUsername);
            } else if (savedOperatorSocial.telegram) {
              setUserTelegramOverride(savedOperatorSocial.telegram);
            } else if (detectedTg?.displayHandle) {
              setUserTelegramOverride(detectedTg.displayHandle);
            }
            if (profileData.whatsappPhone) {
              setUserWhatsappOverride(profileData.whatsappPhone);
            } else if (savedOperatorSocial.whatsapp) {
              setUserWhatsappOverride(savedOperatorSocial.whatsapp);
            }
          } else if (active) {
            if (savedOperatorSocial.telegram || detectedTg?.displayHandle) {
              setUserTelegramOverride(savedOperatorSocial.telegram || detectedTg?.displayHandle || '');
            }
            if (savedOperatorSocial.whatsapp) {
              setUserWhatsappOverride(savedOperatorSocial.whatsapp);
            }
          }
        } catch {
          const detectedTg = detectAutomaticTelegramIdentity();
          const savedOperatorSocial = loadOperatorSocialContact(currentUser.uid);
          if (active && (savedOperatorSocial.telegram || detectedTg?.displayHandle)) {
            setUserTelegramOverride(savedOperatorSocial.telegram || detectedTg?.displayHandle || '');
          }
          if (active && savedOperatorSocial.whatsapp) {
            setUserWhatsappOverride(savedOperatorSocial.whatsapp);
          }
        }

        if (active) {
          const validRoles: AdminRoleType[] = ['owner', 'admin', 'finance_officer', 'auditor'];
          const resolved: ResolvedUserRole =
            roleData?.role && validRoles.includes(roleData.role) ? roleData.role : 'member';
          setUserRole(resolved);
          setRoleResolved(true);
        }
      } catch {
        if (active) {
          setUserRole('member');
          setRoleResolved(true);
        }
      }
    }

    void checkRoles();
    return () => {
      active = false;
    };
  }, [authReady, user]);

  useEffect(() => {
    if (roleResolved && preferredSignInRole === 'staff' && userRole === 'member') {
      setStaffRoleMismatchBanner(true);
    } else if (userRole !== 'member') {
      setStaffRoleMismatchBanner(false);
    }
  }, [roleResolved, preferredSignInRole, userRole]);

  // 3. Firestore Real-Time Listeners (strictly after authReady && user && roleResolved)
  useEffect(() => {
    if (!authReady || !user || !roleResolved) return;
    setDataLoading(true);

    const membersQuery = realIsAuditor
      ? collection(db, 'members')
      : query(collection(db, 'members'), where('createdBy', '==', user.uid));

    const pledgesQuery = realIsAuditor
      ? collection(db, 'monthly_pledges')
      : query(collection(db, 'monthly_pledges'), where('createdBy', '==', user.uid));

    const pledgeHistoryQuery = realIsAuditor
      ? collection(db, 'pledge_history')
      : query(collection(db, 'pledge_history'), where('changedBy', '==', user.uid));

    const obligationsQuery = realIsAuditor
      ? collection(db, 'monthly_obligations')
      : query(collection(db, 'monthly_obligations'), where('createdBy', '==', user.uid));

    const contributionsQuery = realIsAuditor
      ? collection(db, 'contributions')
      : query(collection(db, 'contributions'), where('recordedBy', '==', user.uid));

    const notificationsQuery = realIsAuditor
      ? query(collection(db, 'notifications'), limit(500))
      : query(collection(db, 'notifications'), where('createdBy', '==', user.uid), limit(500));

    let membersLoaded = false;
    let contribLoaded = false;
    let pledgesServerSynced = false;
    let contribServerSynced = false;
    const checkDone = () => {
      if (membersLoaded && contribLoaded) setDataLoading(false);
    };
    const checkServerSync = () => {
      if (pledgesServerSynced && contribServerSynced) setServerSyncReady(true);
    };

    const unsubMembers = onSnapshot(
      membersQuery,
      (snap) => {
        const list: Member[] = snap.docs.map((d) => ({
          ...(d.data() as Omit<Member, 'id'>),
          id: d.id,
        }));
        list.sort((a, b) => a.memberId.localeCompare(b.memberId));
        setMembers(list);
        membersLoaded = true;
        if (!snap.metadata.fromCache) {
          setMembersServerSynced(true);
        }
        checkDone();
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'members')
    );

    const unsubPledges = onSnapshot(
      pledgesQuery,
      (snap) => {
        const list: MonthlyPledge[] = snap.docs.map((d) => ({
          ...(d.data() as Omit<MonthlyPledge, 'id'>),
          id: d.id,
        }));
        list.sort((a, b) => (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || ''));
        setPledges(list);
        if (!snap.metadata.fromCache) {
          pledgesServerSynced = true;
          checkServerSync();
        }
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'monthly_pledges')
    );

    const unsubPledgeHistory = onSnapshot(
      pledgeHistoryQuery,
      (snap) => {
        const list: PledgeHistoryEntry[] = snap.docs.map((d) => ({
          ...(d.data() as Omit<PledgeHistoryEntry, 'id'>),
          id: d.id,
        }));
        list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
        setPledgeHistory(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'pledge_history')
    );

    const unsubObligations = onSnapshot(
      obligationsQuery,
      (snap) => {
        const list: MonthlyObligation[] = snap.docs.map((d) => ({
          ...(d.data() as Omit<MonthlyObligation, 'id'>),
          id: d.id,
        }));
        setObligations(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'monthly_obligations')
    );

    const unsubContributions = onSnapshot(
      contributionsQuery,
      (snap) => {
        const list: Contribution[] = snap.docs.map((d) => ({
          ...(d.data() as Omit<Contribution, 'id'>),
          id: d.id,
        }));
        setContributions(list);
        contribLoaded = true;
        checkDone();
        if (!snap.metadata.fromCache) {
          contribServerSynced = true;
          checkServerSync();
        }
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'contributions')
    );

    const unsubNotifications = onSnapshot(
      notificationsQuery,
      (snap) => {
        const list: AppNotification[] = snap.docs.map((d) => ({
          ...(d.data() as Omit<AppNotification, 'id'>),
          id: d.id,
        }));
        list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
        setNotifications(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'notifications')
    );

    const unsubSettings = onSnapshot(
      doc(db, 'settings', 'center'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as CenterSetting;
          setCenterSettings({
            centerName: data.centerName || TRANSLATIONS.om.centerDefaultName,
            phone: data.phone || '',
            email: data.email || '',
            bankAccountDetails: data.bankAccountDetails || '',
            bankInfoImage: data.bankInfoImage || '',
            monthlyTargetETB: data.monthlyTargetETB ?? 50000,
            defaultCurrency: data.defaultCurrency || 'ETB',
            financialYear: data.financialYear ?? getCurrentEthiopianDate().year,
            calendarSystem: data.calendarSystem || 'ethiopian',
            memberIdFormat: data.memberIdFormat || 'ALF-M-###',
            pledgeRefFormat: data.pledgeRefFormat || 'ALF-PLG-####',
            receiptFormat: data.receiptFormat || 'ALF-REC-{YYYY}-####',
            reminderDayOfMonth: data.reminderDayOfMonth ?? 20,
            enabledChannels: data.enabledChannels || ['website', 'whatsapp', 'telegram', 'email'],
            enabledEvents: data.enabledEvents,
            allowAdvancePayments: data.allowAdvancePayments !== false,
            requirePaymentVerification: Boolean(data.requirePaymentVerification),
            allowMemberSelfRegistration: Boolean(data.allowMemberSelfRegistration),
          });
        }
      },
      (error) => handleFirestoreError(error, OperationType.GET, 'settings/center')
    );

    let unsubAdmins: (() => void) | undefined;
    if (realIsOwner) {
      unsubAdmins = onSnapshot(
        collection(db, 'admins'),
        (snap) => {
          const list: AdminRole[] = snap.docs.map((d) => ({
            ...(d.data() as Omit<AdminRole, 'id'>),
            id: d.id,
          }));
          setAdmins(list);
        },
        (error) => handleFirestoreError(error, OperationType.LIST, 'admins')
      );
    }

    let unsubPublicRegs: (() => void) | undefined;
    if (realIsAuditor) {
      unsubPublicRegs = onSnapshot(
        query(collection(db, 'public_registrations'), orderBy('createdAt', 'desc'), limit(150)),
        (snap) => {
          const list: PublicRegistration[] = snap.docs.map((d) => ({
            ...(d.data() as Omit<PublicRegistration, 'id'>),
            id: d.id,
          }));
          setPublicRegistrations(list);
        },
        (error) => handleFirestoreError(error, OperationType.LIST, 'public_registrations')
      );
    } else {
      setPublicRegistrations([]);
    }

    const auditQuery = realIsAuditor
      ? query(collection(db, 'audit_logs'), orderBy('timestamp', 'desc'), limit(150))
      : query(collection(db, 'audit_logs'), where('actorUid', '==', user.uid), limit(100));

    const unsubAuditLogs = onSnapshot(
      auditQuery,
      (snap) => {
        const list: AuditLog[] = snap.docs.map((d) => {
          const raw = d.data() as {
            action: AuditAction;
            targetType: AuditTargetType;
            targetId: string;
            targetLabel: string;
            details?: string;
            actorUid: string;
            actorEmail: string;
            actorName?: string;
            timestamp?: Timestamp | { toDate?: () => Date } | string | null;
          };
          let createdAt = '';
          if (
            raw.timestamp &&
            typeof raw.timestamp === 'object' &&
            'toDate' in raw.timestamp &&
            typeof raw.timestamp.toDate === 'function'
          ) {
            createdAt = raw.timestamp.toDate().toISOString();
          } else if (typeof raw.timestamp === 'string') {
            createdAt = raw.timestamp;
          }
          return {
            id: d.id,
            action: raw.action,
            targetType: raw.targetType,
            targetId: raw.targetId,
            targetLabel: raw.targetLabel,
            details: raw.details,
            actorUid: raw.actorUid,
            actorEmail: raw.actorEmail,
            actorName: raw.actorName,
            createdAt,
          };
        });
        list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        setAuditLogs(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'audit_logs')
    );

    const unsubCounter = onSnapshot(
      doc(db, 'counters', 'member_sequence'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as { lastSequence?: number };
          const seq =
            typeof data.lastSequence === 'number' && Number.isFinite(data.lastSequence)
              ? Math.max(0, Math.floor(data.lastSequence))
              : 0;
          setMemberSequence(seq);
        } else {
          setMemberSequence(0);
        }
        if (!snap.metadata.fromCache) {
          setCounterServerSynced(true);
        }
      },
      (error) => handleFirestoreError(error, OperationType.GET, 'counters/member_sequence')
    );

    return () => {
      unsubMembers();
      unsubPledges();
      unsubPledgeHistory();
      unsubObligations();
      unsubContributions();
      unsubNotifications();
      unsubSettings();
      unsubAuditLogs();
      unsubCounter();
      if (unsubAdmins) unsubAdmins();
      if (unsubPublicRegs) unsubPublicRegs();
    };
  }, [authReady, user, roleResolved, realIsAuditor, realIsOwner]);

  const suggestedMemberCode = useMemo(
    () => getNextAvailableMemberCode(members, memberSequence),
    [members, memberSequence]
  );

  useEffect(() => {
    if (
      !authReady ||
      !user ||
      !roleResolved ||
      !isFinanceOfficer ||
      dataLoading ||
      !membersServerSynced ||
      !counterServerSynced ||
      !isOnline
    ) {
      return;
    }

    const highestLocal = getHighestMemberCodeSequence(members);
    if (highestLocal <= memberSequence) return;

    let cancelled = false;
    const counterRef = doc(db, 'counters', 'member_sequence');
    void runTransaction(db, async (tx) => {
      const snap = await tx.get(counterRef);
      const existingSeq = snap.exists()
        ? Math.max(
            0,
            Math.floor(Number((snap.data() as { lastSequence?: number }).lastSequence) || 0)
          )
        : 0;
      const targetSeq = Math.min(1000000, Math.max(existingSeq, highestLocal));
      if (!snap.exists() || targetSeq > existingSeq) {
        const payload = {
          lastSequence: targetSeq,
          updatedBy: user.uid,
          updatedAt: new Date().toISOString(),
        };
        if (snap.exists()) {
          tx.update(counterRef, payload);
        } else {
          tx.set(counterRef, payload);
        }
      }
    }).catch((err) => {
      if (!cancelled) {
        handleFirestoreError(err, OperationType.WRITE, 'counters/member_sequence');
      }
    });

    return () => {
      cancelled = true;
    };
  }, [
    authReady,
    user,
    roleResolved,
    isFinanceOfficer,
    dataLoading,
    membersServerSynced,
    counterServerSynced,
    isOnline,
    members,
    memberSequence,
  ]);

  const suggestedPledgeRef = useMemo(() => {
    const nextNum = pledges.length + 1;
    return `ALF-PLG-${String(nextNum).padStart(4, '0')}`;
  }, [pledges.length]);

  const suggestedReceiptNo = useMemo(() => {
    const { year } = getCurrentEthiopianDate();
    return generateNextReceiptNumber({
      ethiopianYear: year,
      existingContributions: contributions,
    });
  }, [contributions]);

  const unreadNotificationCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const pendingContributionsCount = useMemo(
    () => contributions.filter((c) => c.status === 'pending').length,
    [contributions]
  );
  const prevPendingContribCountRef = useRef<number>(0);
  const [pendingContribPopKey, setPendingContribPopKey] = useState(0);
  const [pendingContribArriving, setPendingContribArriving] = useState(false);

  useEffect(() => {
    if (pendingContributionsCount > prevPendingContribCountRef.current) {
      setPendingContribPopKey((k) => k + 1);
      setPendingContribArriving(true);
      const timer = window.setTimeout(() => setPendingContribArriving(false), 4350);
      prevPendingContribCountRef.current = pendingContributionsCount;
      return () => window.clearTimeout(timer);
    }
    prevPendingContribCountRef.current = pendingContributionsCount;
  }, [pendingContributionsCount]);

  const pendingPublicRegistrationsCount = useMemo(
    () => publicRegistrations.filter((r) => r.reviewStatus === 'pending_review').length,
    [publicRegistrations]
  );

  const availableEthYears = useMemo(() => {
    const curYear = getCurrentEthiopianDate().year;
    const yrs = new Set<number>([curYear, activeEthYear, curYear - 1, curYear + 1]);
    contributions.forEach((c) => {
      if (c.ethiopianYear) yrs.add(c.ethiopianYear);
    });
    obligations.forEach((o) => {
      if (o.ethiopianYear) yrs.add(o.ethiopianYear);
    });
    return Array.from(yrs).sort((a, b) => b - a);
  }, [contributions, obligations, activeEthYear]);

  const overdueFollowUpCount = useMemo(() => {
    const summary = computeMonthlyCollectionSummary({
      members,
      pledges,
      pledgeHistory,
      obligations,
      contributions,
      ethiopianYear: activeEthYear,
      ethiopianMonth: activeEthMonth,
      nowEth: getCurrentEthiopianDate(),
    });
    return summary.unpaidCount + summary.partiallyPaidCount;
  }, [members, pledges, pledgeHistory, obligations, contributions, activeEthYear, activeEthMonth]);

  const globalSearchMatches = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    if (!q) return { members: [] as Member[], contributions: [] as Contribution[] };
    const matchedMembers = members
      .filter(
        (m) =>
          (m.fullName || '').toLowerCase().includes(q) ||
          (m.memberId || '').toLowerCase().includes(q) ||
          (m.phoneNumber || '').toLowerCase().includes(q)
      )
      .slice(0, 5);
    const matchedContributions = contributions
      .filter(
        (c) =>
          (c.receiptNumber || '').toLowerCase().includes(q) ||
          (c.memberName || '').toLowerCase().includes(q) ||
          (c.memberId || '').toLowerCase().includes(q)
      )
      .slice(0, 4);
    return { members: matchedMembers, contributions: matchedContributions };
  }, [globalSearch, members, contributions]);

  const visiblePledgeHistory = useMemo(() => {
    const validCodes = new Set<string>();
    const pledgeMemberById = new Map<string, string>();
    members.forEach((m) => validCodes.add(m.memberId));
    pledges.forEach((p) => {
      validCodes.add(p.memberId);
      pledgeMemberById.set(p.id, p.memberId);
    });
    return pledgeHistory
      .map((h) => {
        const mappedMemberId = pledgeMemberById.get(h.pledgeId) || h.memberId;
        return mappedMemberId === h.memberId ? h : { ...h, memberId: mappedMemberId };
      })
      .filter((h) => validCodes.has(h.memberId));
  }, [pledgeHistory, members, pledges]);

  const handleUpdateDesktopAlertsConfig = (next: DesktopAlertsConfig) => {
    setDesktopAlertsConfig(next);
    saveDesktopAlertsConfig(next);
  };

  const handleRequestDesktopPermission = async () => {
    const perm = await requestDesktopNotificationPermission();
    setNotificationPermission(perm);
    return perm;
  };

  const handleTestDesktopNotification = () =>
    triggerTestDesktopNotification({
      thresholdETB: desktopAlertsConfig.thresholdETB,
      centerName: centerSettings.centerName || t.centerDefaultName,
      lang,
      onClick: () => setActiveTab('contributions'),
    });

  useEffect(() => {
    if (!authReady || !user || !roleResolved || dataLoading) return;

    if (!contribAlertsHydratedRef.current) {
      const seededIds = new Set<string>();
      contributions.forEach((c) => {
        if (c.status === 'pending' && (Number(c.amountETB) || 0) >= desktopAlertsConfig.thresholdETB) {
          seededIds.add(c.id);
        }
      });
      seenHighValuePendingIdsRef.current = seededIds;
      prevContributionsRef.current = contributions;
      contribAlertsHydratedRef.current = true;
      return;
    }

    const { triggered, nextSeenIds } = detectNewHighValuePendingPayments({
      previousContributions: prevContributionsRef.current,
      nextContributions: contributions,
      thresholdETB: desktopAlertsConfig.thresholdETB,
      seenAlertedIds: seenHighValuePendingIdsRef.current,
    });

    prevContributionsRef.current = contributions;
    seenHighValuePendingIdsRef.current = nextSeenIds;

    if (isFinanceOfficer && desktopAlertsConfig.enabled && triggered.length > 0) {
      setHighValuePendingBanner(triggered[triggered.length - 1]);
      triggered.forEach((item) => {
        triggerHighValuePendingDesktopNotification({
          contribution: item,
          centerName: centerSettings.centerName || t.centerDefaultName,
          lang,
          onSelect: () => {
            setActiveTab('contributions');
            setHighValuePendingBanner(null);
          },
        });
      });
    }
  }, [
    contributions,
    dataLoading,
    authReady,
    user,
    roleResolved,
    isFinanceOfficer,
    desktopAlertsConfig.enabled,
    desktopAlertsConfig.thresholdETB,
    centerSettings.centerName,
    lang,
    t.centerDefaultName,
  ]);

  // Keep zero-PII /member_live_passes/{memberId}_{year} docs updated whenever payments,
  // pledges, or member profiles change — so previously sent member links automatically
  // reflect the latest payment status without generating a new link.
  useEffect(() => {
    if (
      !authReady ||
      !user ||
      !realIsFinanceOfficer ||
      !membersServerSynced ||
      !serverSyncReady ||
      !isOnline ||
      members.length === 0
    ) {
      return;
    }

    const storageKey = `alfurqaan_live_pass_fp_v1_${user.uid}`;
    const timer = window.setTimeout(() => {
      const nowEth = getCurrentEthiopianDate();
      const targetYears = new Set<number>([nowEth.year]);
      contributions.forEach((c) => {
        if (c.ethiopianYear >= 2000 && c.ethiopianYear <= 2200) {
          targetYears.add(c.ethiopianYear);
        }
      });

      let cachedFp: Record<string, string> = {};
      try {
        const raw = localStorage.getItem(storageKey);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') {
            cachedFp = parsed as Record<string, string>;
          }
        }
      } catch {
        cachedFp = {};
      }

      const toSync: ReturnType<typeof buildMemberLivePassDoc>[] = [];
      const nextFp: Record<string, string> = { ...cachedFp };

      targetYears.forEach((yr) => {
        const rows = computeMemberSummaryRows(members, contributions, yr, nowEth);
        rows.forEach((row) => {
          const pass = buildMemberLivePassDoc({
            row,
            contributions,
            ethiopianYear: yr,
            updatedBy: user.uid,
            nowEth,
          });
          const fp = computeLivePassFingerprint(pass);
          if (cachedFp[pass.passKey] !== fp) {
            toSync.push(pass);
            nextFp[pass.passKey] = fp;
          }
        });
      });

      if (toSync.length === 0) return;

      void syncMemberLivePassesBatch(toSync)
        .then((written) => {
          if (written > 0) {
            try {
              localStorage.setItem(storageKey, JSON.stringify(nextFp));
            } catch {
              // ignore storage quota errors
            }
          }
        })
        .catch(() => {
          // Diagnostic details are already logged by handleFirestoreError.
          // Do not cache fingerprints so the next sync retries automatically.
        });
    }, 1500);

    return () => window.clearTimeout(timer);
  }, [
    authReady,
    user,
    realIsFinanceOfficer,
    membersServerSynced,
    serverSyncReady,
    isOnline,
    members,
    contributions,
  ]);

  const buildAuditPayload = (params: {
    action: AuditAction;
    targetType: AuditTargetType;
    targetId: string;
    targetLabel: string;
    details?: string;
  }) => {
    if (!user) return null;
    const actorEmail = (formatAccountIdentifier(user.email) || user.uid).slice(
      0,
      SCHEMA_LIMITS.AUDIT_ACTOR_EMAIL
    );
    const actorName = (
      user.displayName ||
      userDisplayNameOverride ||
      actorEmail
    ).slice(0, SCHEMA_LIMITS.AUDIT_ACTOR_NAME);
    return {
      action: params.action,
      targetType: params.targetType,
      targetId: params.targetId.slice(0, SCHEMA_LIMITS.AUDIT_TARGET_ID) || 'unknown',
      targetLabel: params.targetLabel.slice(0, SCHEMA_LIMITS.AUDIT_TARGET_LABEL) || 'Record',
      details: (params.details || '').slice(0, SCHEMA_LIMITS.AUDIT_DETAILS),
      actorUid: user.uid.slice(0, SCHEMA_LIMITS.AUDIT_ACTOR_UID),
      actorEmail,
      actorName,
      timestamp: serverTimestamp(),
    };
  };

  const recordAuditLog = async (params: {
    action: AuditAction;
    targetType: AuditTargetType;
    targetId: string;
    targetLabel: string;
    details?: string;
  }) => {
    const payload = buildAuditPayload(params);
    if (!payload) return;
    const logId = sanitizeDocId(
      `log-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
    );
    const path = `audit_logs/${logId}`;
    try {
      await setDoc(doc(db, 'audit_logs', logId), payload);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  };

  // Sync a single monthly obligation document cleanly inside an atomic batch
  const syncObligationInBatch = (
    batch: WriteBatch,
    memberId: string,
    ethMonth: string,
    ethYear: number,
    updatedContributions: Contribution[],
    now: string
  ) => {
    if (!user || !isFinanceOfficer) return;
    const member = members.find((m) => m.memberId === memberId);
    if (!member) return;

    const pledge =
      pledges.find((p) => p.memberId === memberId && p.status === 'active') ||
      pledges.find((p) => p.memberId === memberId) ||
      null;
    const existingOb =
      obligations.find(
        (ob) =>
          ob.memberId === memberId &&
          ob.ethiopianYear === ethYear &&
          ob.ethiopianMonth === ethMonth
      ) || null;

    const computed = computeMemberPeriodObligation({
      member,
      pledge,
      pledgeHistory,
      existingObligation: existingOb,
      contributions: updatedContributions,
      ethiopianYear: ethYear,
      ethiopianMonth: ethMonth,
    });

    // Only write an obligation record if an obligation already exists or expected > 0 or payments exist
    if (!existingOb && computed.expectedAmountETB === 0 && computed.paidAmountETB === 0 && computed.pendingAmountETB === 0) {
      return;
    }

    const obDocId = existingOb?.id || buildObligationDocId(memberId, ethYear, ethMonth);
    const basePayload = {
      memberId: member.memberId.slice(0, SCHEMA_LIMITS.MEMBER_CODE),
      memberName: member.fullName.slice(0, SCHEMA_LIMITS.MEMBER_FULL_NAME),
      ...(pledge?.id ? { pledgeId: pledge.id.slice(0, SCHEMA_LIMITS.DOC_ID) } : {}),
      ...(pledge?.pledgeReference
        ? { pledgeReference: pledge.pledgeReference.slice(0, SCHEMA_LIMITS.PLEDGE_REF) }
        : {}),
      ethiopianMonth: ethMonth.slice(0, SCHEMA_LIMITS.CONTRIBUTION_MONTH),
      ethiopianYear: ethYear,
      expectedAmountETB: computed.expectedAmountETB,
      paidAmountETB: computed.paidAmountETB,
      pendingAmountETB: computed.pendingAmountETB,
      remainingAmountETB: computed.remainingAmountETB,
      status: computed.status,
      createdBy: existingOb?.createdBy || user.uid,
      createdAt: existingOb?.createdAt || now,
      updatedAt: now,
    };

    if (existingOb) {
      batch.update(doc(db, 'monthly_obligations', obDocId), basePayload);
    } else {
      batch.set(doc(db, 'monthly_obligations', obDocId), basePayload);
    }
  };

  // Member Mutations
  const handleSaveMember = async (
    data: Omit<Member, 'id' | 'halqa' | 'createdBy' | 'createdByEmail' | 'createdAt' | 'updatedAt'>,
    options?: { isAutoCode?: boolean }
  ) => {
    if (!user || isReadOnly) return;
    const now = new Date().toISOString();

    if (editingMember) {
      const path = `members/${editingMember.id}`;
      const oldCode = editingMember.memberId;
      const nextCode = isFinanceOfficer
        ? data.memberId.trim().slice(0, SCHEMA_LIMITS.MEMBER_CODE) || oldCode
        : oldCode;
      const codeChanged = isFinanceOfficer && nextCode !== oldCode;

      const updatePayload: Record<string, unknown> = {
        fullName: data.fullName.slice(0, SCHEMA_LIMITS.MEMBER_FULL_NAME),
        phoneNumber: data.phoneNumber.slice(0, SCHEMA_LIMITS.MEMBER_PHONE),
        altPhoneNumber: (data.altPhoneNumber || '').slice(0, SCHEMA_LIMITS.MEMBER_PHONE),
        gender: data.gender || 'unspecified',
        email: (data.email || '').slice(0, SCHEMA_LIMITS.MEMBER_EMAIL),
        telegramUsername: (data.telegramUsername || '').slice(0, SCHEMA_LIMITS.MEMBER_TELEGRAM),
        whatsappPhone: (data.whatsappPhone || '').slice(0, SCHEMA_LIMITS.MEMBER_PHONE),
        monthlyPledgeETB: Math.max(0, Number(data.monthlyPledgeETB) || 0),
        status: data.status,
        category: data.category || 'other',
        city: (data.city || '').slice(0, SCHEMA_LIMITS.MEMBER_CITY),
        kebele: (data.kebele || '').slice(0, SCHEMA_LIMITS.MEMBER_KEBELE),
        notes: (data.notes || '').slice(0, SCHEMA_LIMITS.MEMBER_NOTES),
        updatedAt: now,
      };
      if (codeChanged) {
        updatePayload.memberId = nextCode;
      }
      if (isFinanceOfficer) {
        updatePayload.memberAccountEmail = (data.memberAccountEmail || '').slice(
          0,
          SCHEMA_LIMITS.MEMBER_EMAIL
        );
        updatePayload.registrationDate = (
          data.registrationDate ||
          editingMember.registrationDate ||
          now.slice(0, 10)
        ).slice(0, 64);
      }

      const cleanPledge = Math.max(0, Number(data.monthlyPledgeETB) || 0);
      const cleanFullName = data.fullName.slice(0, SCHEMA_LIMITS.MEMBER_FULL_NAME);
      const stamp = Date.now().toString(36);
      const currentEth = getCurrentEthiopianDate();
      const actorEmail = (user.email || user.uid).slice(0, SCHEMA_LIMITS.ADMIN_EMAIL);
      const actorName = (user.displayName || actorEmail).slice(0, SCHEMA_LIMITS.MEMBER_FULL_NAME);

      const activeOrLatestPledge =
        pledges.find((p) => p.memberId === oldCode && p.status === 'active') ||
        pledges.find((p) => p.memberId === oldCode) ||
        null;

      const writeOps: BatchOp[] = [
        {
          type: 'update',
          ref: doc(db, 'members', editingMember.id),
          data: updatePayload,
        },
      ];
      const obDeleteOps: BatchOp[] = [];

      if (codeChanged) {
        contributions.forEach((c) => {
          if (c.memberId === oldCode) {
            writeOps.push({
              type: 'update',
              ref: doc(db, 'contributions', c.id),
              data: {
                memberId: nextCode.slice(0, SCHEMA_LIMITS.CONTRIBUTION_MEMBER_ID),
                memberName: data.fullName.slice(0, SCHEMA_LIMITS.CONTRIBUTION_MEMBER_NAME),
                updatedAt: now,
              },
            });
          }
        });

        pledges.forEach((p) => {
          if (p.memberId === oldCode) {
            const pUpdate: Record<string, unknown> = {
              memberId: nextCode,
              memberName: cleanFullName,
              updatedAt: now,
            };
            if (isFinanceOfficer && p.id === activeOrLatestPledge?.id && cleanPledge > 0 && p.monthlyAmountETB !== cleanPledge) {
              pUpdate.monthlyAmountETB = cleanPledge;
            }
            writeOps.push({
              type: 'update',
              ref: doc(db, 'monthly_pledges', p.id),
              data: pUpdate,
            });
          }
        });

        obligations.forEach((ob) => {
          if (ob.memberId === oldCode) {
            obDeleteOps.push({
              type: 'delete',
              ref: doc(db, 'monthly_obligations', ob.id),
            });
            const newObId = buildObligationDocId(nextCode, ob.ethiopianYear, ob.ethiopianMonth);
            writeOps.push({
              type: 'set',
              ref: doc(db, 'monthly_obligations', newObId),
              data: {
                memberId: nextCode,
                memberName: cleanFullName,
                ...(ob.pledgeId ? { pledgeId: ob.pledgeId.slice(0, SCHEMA_LIMITS.DOC_ID) } : {}),
                ...(ob.pledgeReference
                  ? { pledgeReference: ob.pledgeReference.slice(0, SCHEMA_LIMITS.PLEDGE_REF) }
                  : {}),
                ethiopianMonth: ob.ethiopianMonth.slice(0, SCHEMA_LIMITS.CONTRIBUTION_MONTH),
                ethiopianYear: ob.ethiopianYear,
                expectedAmountETB: ob.expectedAmountETB,
                paidAmountETB: ob.paidAmountETB,
                pendingAmountETB: ob.pendingAmountETB,
                remainingAmountETB: ob.remainingAmountETB,
                status: ob.status,
                createdBy: user.uid,
                createdAt: ob.createdAt || now,
                updatedAt: now,
              },
            });
          }
        });
      } else if (isFinanceOfficer && activeOrLatestPledge) {
        if (cleanPledge > 0 && activeOrLatestPledge.monthlyAmountETB !== cleanPledge) {
          writeOps.push({
            type: 'update',
            ref: doc(db, 'monthly_pledges', activeOrLatestPledge.id),
            data: {
              memberName: cleanFullName,
              monthlyAmountETB: cleanPledge,
              updatedAt: now,
            },
          });
        } else if (activeOrLatestPledge.memberName !== cleanFullName) {
          writeOps.push({
            type: 'update',
            ref: doc(db, 'monthly_pledges', activeOrLatestPledge.id),
            data: {
              memberName: cleanFullName,
              updatedAt: now,
            },
          });
        }
      }

      if (isFinanceOfficer && cleanPledge !== editingMember.monthlyPledgeETB) {
        if (activeOrLatestPledge && cleanPledge > 0) {
          const histId = sanitizeDocId(`plgh-${stamp}-${Math.random().toString(36).slice(2, 6)}`);
          writeOps.push({
            type: 'set',
            ref: doc(db, 'pledge_history', histId),
            data: {
              pledgeId: activeOrLatestPledge.id.slice(0, SCHEMA_LIMITS.DOC_ID),
              pledgeReference: activeOrLatestPledge.pledgeReference.slice(0, SCHEMA_LIMITS.PLEDGE_REF),
              memberId: nextCode.slice(0, SCHEMA_LIMITS.MEMBER_CODE),
              memberName: cleanFullName,
              changeType: 'amended' as PledgeChangeType,
              previousAmountETB: activeOrLatestPledge.monthlyAmountETB,
              newAmountETB: cleanPledge,
              previousStatus: activeOrLatestPledge.status,
              newStatus: activeOrLatestPledge.status,
              effectiveMonth: ETHIOPIAN_MONTHS[0],
              effectiveYear: currentEth.year,
              reason: 'Monthly pledge updated from Member profile'.slice(0, SCHEMA_LIMITS.PLEDGE_REASON),
              changedBy: user.uid,
              changedByEmail: actorEmail,
              createdAt: now,
            },
          });
        } else if (
          !activeOrLatestPledge &&
          cleanPledge > 0 &&
          data.status !== 'suspended'
        ) {
          const pledgeDocId = sanitizeDocId(`PLG-${nextCode}-${stamp}`);
          const pledgeRef = `ALF-PLG-${nextCode}`.slice(0, SCHEMA_LIMITS.PLEDGE_REF);
          const regDate = (
            data.registrationDate ||
            editingMember.registrationDate ||
            now.slice(0, 10)
          ).slice(0, 64);

          writeOps.push({
            type: 'set',
            ref: doc(db, 'monthly_pledges', pledgeDocId),
            data: {
              pledgeReference: pledgeRef,
              memberId: nextCode,
              memberName: cleanFullName,
              monthlyAmountETB: cleanPledge,
              startMonth: ETHIOPIAN_MONTHS[0],
              startYear: currentEth.year,
              durationType: 'ongoing',
              paymentFrequency: 'monthly',
              preferredPaymentMethod: 'bank_transfer',
              registrationDate: regDate,
              status: 'active' as PledgeStatus,
              notes: 'Monthly pledge created from Member profile'.slice(0, SCHEMA_LIMITS.PLEDGE_NOTES),
              createdBy: user.uid,
              createdByName: actorName,
              createdAt: now,
              updatedAt: now,
            },
          });

          const histId = sanitizeDocId(`plgh-${stamp}-${Math.random().toString(36).slice(2, 6)}`);
          writeOps.push({
            type: 'set',
            ref: doc(db, 'pledge_history', histId),
            data: {
              pledgeId: pledgeDocId.slice(0, SCHEMA_LIMITS.DOC_ID),
              pledgeReference: pledgeRef,
              memberId: nextCode,
              memberName: cleanFullName,
              changeType: 'created' as PledgeChangeType,
              previousAmountETB: 0,
              newAmountETB: cleanPledge,
              newStatus: 'active' as PledgeStatus,
              effectiveMonth: ETHIOPIAN_MONTHS[0],
              effectiveYear: currentEth.year,
              reason: 'Initial monthly pledge from Member profile'.slice(0, SCHEMA_LIMITS.PLEDGE_REASON),
              changedBy: user.uid,
              changedByEmail: actorEmail,
              createdAt: now,
            },
          });
        }
      }

      if (obDeleteOps.length > 0) {
        await commitOpsInChunks(obDeleteOps, OperationType.DELETE, 'monthly_obligations');
      }
      if (writeOps.length === 1 && writeOps[0].type === 'update') {
        try {
          await updateDoc(doc(db, 'members', editingMember.id), updatePayload);
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, path);
        }
      } else {
        await commitOpsInChunks(writeOps, OperationType.UPDATE, path);
      }

      if (codeChanged) {
        const editedSeq = extractMemberCodeSequence(nextCode);
        if (editedSeq !== null && editedSeq > memberSequence) {
          try {
            await setDoc(doc(db, 'counters', 'member_sequence'), {
              lastSequence: Math.min(1000000, editedSeq),
              updatedBy: user.uid,
              updatedAt: now,
            });
          } catch (err) {
            handleFirestoreError(err, OperationType.WRITE, 'counters/member_sequence');
          }
        }
      }

      await recordAuditLog({
        action: 'member_updated',
        targetType: 'member',
        targetId: nextCode,
        targetLabel: data.fullName,
        details: `${codeChanged ? `${oldCode} -> ${nextCode} · ` : ''}${data.category || 'other'} · ${data.status} · ${data.monthlyPledgeETB} ETB`,
      });
    } else {
      const stamp = Date.now().toString(36);
      const cleanPledge = Math.max(0, Number(data.monthlyPledgeETB) || 0);
      const regDate = (data.registrationDate || now.slice(0, 10)).slice(0, 64);
      const counterRef = doc(db, 'counters', 'member_sequence');
      const usedCodes = new Set(members.map((m) => m.memberId.trim().toUpperCase()));
      const highestLocalSeq = getHighestMemberCodeSequence(members);
      const useAutoSequence = !isFinanceOfficer || Boolean(options?.isAutoCode);

      let assignedCode = data.memberId.trim().slice(0, SCHEMA_LIMITS.MEMBER_CODE);

      try {
        assignedCode = await runTransaction(db, async (tx) => {
          const counterSnap = await tx.get(counterRef);
          const existingSeq = counterSnap.exists()
            ? Math.max(
                0,
                Math.floor(
                  Number((counterSnap.data() as { lastSequence?: number }).lastSequence) || 0
                )
              )
            : 0;

          let finalCode: string;
          let nextCounterSeq = existingSeq;

          if (!isFinanceOfficer) {
            const seq = existingSeq + 1;
            finalCode = formatMemberCode(seq);
            nextCounterSeq = seq;
          } else if (useAutoSequence) {
            let seq = Math.max(existingSeq, highestLocalSeq) + 1;
            while (usedCodes.has(formatMemberCode(seq))) {
              seq += 1;
            }
            finalCode = formatMemberCode(seq);
            nextCounterSeq = Math.max(existingSeq, seq);
          } else {
            const manualCode = data.memberId.trim().slice(0, SCHEMA_LIMITS.MEMBER_CODE);
            const manualSeq = extractMemberCodeSequence(manualCode);
            finalCode = manualCode;
            nextCounterSeq = Math.max(existingSeq, highestLocalSeq, manualSeq ?? 0);
          }

          if (!counterSnap.exists() || nextCounterSeq > existingSeq) {
            const counterPayload = {
              lastSequence: Math.min(1000000, Math.max(0, nextCounterSeq)),
              updatedBy: user.uid,
              updatedAt: now,
            };
            if (counterSnap.exists()) {
              tx.update(counterRef, counterPayload);
            } else {
              tx.set(counterRef, counterPayload);
            }
          }

          const docId = sanitizeDocId(`${finalCode}-${stamp}`);
          tx.set(doc(db, 'members', docId), {
            fullName: data.fullName.slice(0, SCHEMA_LIMITS.MEMBER_FULL_NAME),
            phoneNumber: data.phoneNumber.slice(0, SCHEMA_LIMITS.MEMBER_PHONE),
            altPhoneNumber: (data.altPhoneNumber || '').slice(0, SCHEMA_LIMITS.MEMBER_PHONE),
            gender: data.gender || 'unspecified',
            email: (data.email || '').slice(0, SCHEMA_LIMITS.MEMBER_EMAIL),
            memberAccountEmail: (
              data.memberAccountEmail || (!isFinanceOfficer ? user.email || '' : '')
            )
              .trim()
              .toLowerCase()
              .slice(0, SCHEMA_LIMITS.MEMBER_EMAIL),
            telegramUsername: (data.telegramUsername || '').slice(0, SCHEMA_LIMITS.MEMBER_TELEGRAM),
            whatsappPhone: (data.whatsappPhone || '').slice(0, SCHEMA_LIMITS.MEMBER_PHONE),
            memberId: finalCode,
            monthlyPledgeETB: cleanPledge,
            status: data.status,
            category: data.category || 'other',
            city: (data.city || '').slice(0, SCHEMA_LIMITS.MEMBER_CITY),
            kebele: (data.kebele || '').slice(0, SCHEMA_LIMITS.MEMBER_KEBELE),
            registrationDate: regDate,
            notes: (data.notes || '').slice(0, SCHEMA_LIMITS.MEMBER_NOTES),
            createdBy: user.uid,
            createdByEmail: (user.email || '').slice(0, SCHEMA_LIMITS.ADMIN_EMAIL),
            createdAt: now,
            updatedAt: now,
          });

          const shouldCreateInitialPledge =
            isFinanceOfficer &&
            cleanPledge > 0 &&
            data.status !== 'suspended' &&
            !pledges.some((p) => p.memberId === finalCode);

          if (shouldCreateInitialPledge) {
            const currentEth = getCurrentEthiopianDate();
            const actorEmail = (user.email || user.uid).slice(0, SCHEMA_LIMITS.ADMIN_EMAIL);
            const actorName = (user.displayName || actorEmail).slice(
              0,
              SCHEMA_LIMITS.MEMBER_FULL_NAME
            );
            const pledgeDocId = sanitizeDocId(`PLG-${finalCode}-${stamp}`);
            const pledgeRef = `ALF-PLG-${finalCode}`.slice(0, SCHEMA_LIMITS.PLEDGE_REF);

            tx.set(doc(db, 'monthly_pledges', pledgeDocId), {
              pledgeReference: pledgeRef,
              memberId: finalCode,
              memberName: data.fullName.slice(0, SCHEMA_LIMITS.MEMBER_FULL_NAME),
              monthlyAmountETB: cleanPledge,
              startMonth: ETHIOPIAN_MONTHS[0],
              startYear: currentEth.year,
              durationType: 'ongoing',
              paymentFrequency: 'monthly',
              preferredPaymentMethod: 'bank_transfer',
              registrationDate: regDate,
              status: 'active' as PledgeStatus,
              notes: 'Initial monthly pledge at member registration'.slice(
                0,
                SCHEMA_LIMITS.PLEDGE_NOTES
              ),
              createdBy: user.uid,
              createdByName: actorName,
              createdAt: now,
              updatedAt: now,
            });

            const histId = sanitizeDocId(
              `plgh-${stamp}-${Math.random().toString(36).slice(2, 6)}`
            );
            tx.set(doc(db, 'pledge_history', histId), {
              pledgeId: pledgeDocId.slice(0, SCHEMA_LIMITS.DOC_ID),
              pledgeReference: pledgeRef,
              memberId: finalCode,
              memberName: data.fullName.slice(0, SCHEMA_LIMITS.MEMBER_FULL_NAME),
              changeType: 'created' as PledgeChangeType,
              previousAmountETB: 0,
              newAmountETB: cleanPledge,
              newStatus: 'active' as PledgeStatus,
              effectiveMonth: ETHIOPIAN_MONTHS[0],
              effectiveYear: currentEth.year,
              reason: 'Initial pledge created upon member registration'.slice(
                0,
                SCHEMA_LIMITS.PLEDGE_REASON
              ),
              changedBy: user.uid,
              changedByEmail: actorEmail,
              createdAt: now,
            });
          }

          return finalCode;
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, 'members');
      }

      await recordAuditLog({
        action: 'member_created',
        targetType: 'member',
        targetId: assignedCode,
        targetLabel: data.fullName,
        details: `${data.category || 'other'} · ${data.phoneNumber} · ${cleanPledge} ETB`,
      });
    }
  };

  const handleSubmitPublicRegistration = async (
    data: Omit<Member, 'id' | 'halqa' | 'createdBy' | 'createdByEmail' | 'createdAt' | 'updatedAt'>,
    inviteToken?: string | null
  ): Promise<MemberSaveReceipt> => {
    const { docId, payload } = buildPublicRegistrationPayload(
      {
        fullName: data.fullName,
        phoneNumber: data.phoneNumber,
        altPhoneNumber: data.altPhoneNumber,
        gender: data.gender,
        email: data.email,
        memberAccountEmail: data.memberAccountEmail,
        telegramUsername: data.telegramUsername,
        whatsappPhone: data.whatsappPhone,
        monthlyPledgeETB: data.monthlyPledgeETB,
        status: data.status,
        category: data.category,
        city: data.city,
        kebele: data.kebele,
        registrationDate: data.registrationDate,
        notes: data.notes,
      },
      {
        inviteToken: inviteToken || null,
        submittedByUid: user?.uid || null,
      }
    );

    try {
      await setDoc(doc(db, 'public_registrations', docId), payload);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.toLowerCase().includes('offline') || msg.toLowerCase().includes('unavailable')) {
        throw new Error(
          lang === 'om'
            ? 'Interneetni keessan addaan citeera. Maaloo interneetii mirkaneessatii irra deebi’aa ergaa.'
            : 'Unable to reach Firestore right now. Please check your internet connection and try again.'
        );
      }
      throw new Error(
        lang === 'om'
          ? 'Galmee erguun hin milkoofne. Maaloo odeeffannoo keessan sirreessatii irra deebi’aa yaalaa.'
          : 'Could not submit registration. Please verify your details and try again.'
      );
    }

    return {
      referenceCode: payload.referenceCode,
      submittedAt: payload.createdAt,
      summary: {
        fullName: payload.fullName,
        phoneNumber: payload.phoneNumber,
        monthlyPledgeETB: payload.monthlyPledgeETB,
        status: payload.status,
      },
    };
  };

  const handleApprovePublicRegistration = async (reg: PublicRegistration): Promise<string> => {
    if (!user || !isFinanceOfficer) {
      throw new Error(
        lang === 'om'
          ? 'Galmee mirkaneessuuf aangoon Finance Officer/Admin barbaachisa.'
          : 'Finance Officer or Admin role is required to approve registrations.'
      );
    }
    const now = new Date().toISOString();
    const stamp = Date.now().toString(36);
    const cleanPledge = Math.max(0, Number(reg.monthlyPledgeETB) || 0);
    const regDate = (reg.registrationDate || reg.createdAt || now).slice(0, 64);
    const counterRef = doc(db, 'counters', 'member_sequence');
    const regRef = doc(db, 'public_registrations', reg.id);
    const usedCodes = new Set(members.map((m) => m.memberId.trim().toUpperCase()));
    const highestLocalSeq = getHighestMemberCodeSequence(members);
    const actorEmail = (user.email || user.uid).slice(0, SCHEMA_LIMITS.ADMIN_EMAIL);
    const actorName = (user.displayName || actorEmail).slice(0, SCHEMA_LIMITS.MEMBER_FULL_NAME);

    let assignedCode = '';
    try {
      assignedCode = await runTransaction(db, async (tx) => {
        const counterSnap = await tx.get(counterRef);
        const existingSeq = counterSnap.exists()
          ? Math.max(
              0,
              Math.floor(
                Number((counterSnap.data() as { lastSequence?: number }).lastSequence) || 0
              )
            )
          : 0;

        let seq = Math.max(existingSeq, highestLocalSeq) + 1;
        while (usedCodes.has(formatMemberCode(seq))) {
          seq += 1;
        }
        const finalCode = formatMemberCode(seq);
        const nextCounterSeq = Math.max(existingSeq, seq);

        if (!counterSnap.exists() || nextCounterSeq > existingSeq) {
          const counterPayload = {
            lastSequence: Math.min(1000000, Math.max(0, nextCounterSeq)),
            updatedBy: user.uid,
            updatedAt: now,
          };
          if (counterSnap.exists()) {
            tx.update(counterRef, counterPayload);
          } else {
            tx.set(counterRef, counterPayload);
          }
        }

        const docId = sanitizeDocId(`${finalCode}-${stamp}`);
        tx.set(doc(db, 'members', docId), {
          fullName: reg.fullName.slice(0, SCHEMA_LIMITS.MEMBER_FULL_NAME),
          phoneNumber: reg.phoneNumber.slice(0, SCHEMA_LIMITS.MEMBER_PHONE),
          altPhoneNumber: (reg.altPhoneNumber || '').slice(0, SCHEMA_LIMITS.MEMBER_PHONE),
          gender: reg.gender || 'unspecified',
          email: (reg.email || '').slice(0, SCHEMA_LIMITS.MEMBER_EMAIL),
          memberAccountEmail: (reg.memberAccountEmail || '')
            .trim()
            .toLowerCase()
            .slice(0, SCHEMA_LIMITS.MEMBER_EMAIL),
          telegramUsername: (reg.telegramUsername || '').slice(0, SCHEMA_LIMITS.MEMBER_TELEGRAM),
          whatsappPhone: (reg.whatsappPhone || '').slice(0, SCHEMA_LIMITS.MEMBER_PHONE),
          memberId: finalCode,
          monthlyPledgeETB: cleanPledge,
          status: reg.status,
          category: reg.category || 'other',
          city: (reg.city || '').slice(0, SCHEMA_LIMITS.MEMBER_CITY),
          kebele: (reg.kebele || '').slice(0, SCHEMA_LIMITS.MEMBER_KEBELE),
          registrationDate: regDate,
          notes: buildMemberNotesFromPublicReg(reg.notes, reg.referenceCode),
          createdBy: user.uid,
          createdByEmail: actorEmail,
          createdAt: now,
          updatedAt: now,
        });

        if (cleanPledge > 0) {
          const currentEth = getCurrentEthiopianDate();
          const pledgeDocId = sanitizeDocId(`PLG-${finalCode}-${stamp}`);
          const pledgeRef = `ALF-PLG-${finalCode}`.slice(0, SCHEMA_LIMITS.PLEDGE_REF);

          tx.set(doc(db, 'monthly_pledges', pledgeDocId), {
            pledgeReference: pledgeRef,
            memberId: finalCode,
            memberName: reg.fullName.slice(0, SCHEMA_LIMITS.MEMBER_FULL_NAME),
            monthlyAmountETB: cleanPledge,
            startMonth: ETHIOPIAN_MONTHS[0],
            startYear: currentEth.year,
            durationType: 'ongoing',
            paymentFrequency: 'monthly',
            preferredPaymentMethod: 'bank_transfer',
            registrationDate: regDate,
            status: 'active' as PledgeStatus,
            notes: `Approved from public registration ${reg.referenceCode}`.slice(
              0,
              SCHEMA_LIMITS.PLEDGE_NOTES
            ),
            createdBy: user.uid,
            createdByName: actorName,
            createdAt: now,
            updatedAt: now,
          });

          const histId = sanitizeDocId(`plgh-${stamp}-${Math.random().toString(36).slice(2, 6)}`);
          tx.set(doc(db, 'pledge_history', histId), {
            pledgeId: pledgeDocId.slice(0, SCHEMA_LIMITS.DOC_ID),
            pledgeReference: pledgeRef,
            memberId: finalCode,
            memberName: reg.fullName.slice(0, SCHEMA_LIMITS.MEMBER_FULL_NAME),
            changeType: 'created' as PledgeChangeType,
            previousAmountETB: 0,
            newAmountETB: cleanPledge,
            newStatus: 'active' as PledgeStatus,
            effectiveMonth: ETHIOPIAN_MONTHS[0],
            effectiveYear: currentEth.year,
            reason: `Approved from public link (${reg.referenceCode})`.slice(
              0,
              SCHEMA_LIMITS.PLEDGE_REASON
            ),
            changedBy: user.uid,
            changedByEmail: actorEmail,
            createdAt: now,
          });
        }

        tx.update(regRef, {
          reviewStatus: 'approved',
          reviewedBy: user.uid,
          reviewedByEmail: actorEmail,
          reviewedAt: now,
          approvedMemberId: finalCode,
        });

        return finalCode;
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `public_registrations/${reg.id}`);
      throw err;
    }

    await recordAuditLog({
      action: 'member_created',
      targetType: 'member',
      targetId: assignedCode,
      targetLabel: reg.fullName,
      details: `Approved public registration ${reg.referenceCode} · ${reg.phoneNumber} · ${cleanPledge} ETB`,
    });

    return assignedCode;
  };

  const handleRejectPublicRegistration = async (
    reg: PublicRegistration,
    reviewNotes?: string
  ): Promise<void> => {
    if (!user || !isFinanceOfficer) {
      throw new Error(
        lang === 'om'
          ? 'Galmee haquuf aangoon Finance Officer/Admin barbaachisa.'
          : 'Finance Officer or Admin role is required to reject registrations.'
      );
    }
    const now = new Date().toISOString();
    const actorEmail = (user.email || user.uid).slice(0, SCHEMA_LIMITS.ADMIN_EMAIL);
    const updateData: Record<string, unknown> = {
      reviewStatus: 'rejected',
      reviewedBy: user.uid,
      reviewedByEmail: actorEmail,
      reviewedAt: now,
    };
    const trimmedNotes = (reviewNotes || '').trim().slice(0, SCHEMA_LIMITS.PUBLIC_REG_REVIEW_NOTES);
    if (trimmedNotes) {
      updateData.reviewNotes = trimmedNotes;
    }
    try {
      await updateDoc(doc(db, 'public_registrations', reg.id), updateData);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `public_registrations/${reg.id}`);
      throw err;
    }
  };

  const canEditMemberRecord = (m: Member): boolean =>
    Boolean(user) && !isReadOnly && (isFinanceOfficer || (canWrite && m.createdBy === user?.uid));

  const handleQuickUpdateMember = async (
    targetMember: Member,
    updates: QuickFillMemberUpdate
  ) => {
    if (!user || !canEditMemberRecord(targetMember)) return;
    const now = new Date().toISOString();
    const cleanPhone = updates.phoneNumber.trim().slice(0, SCHEMA_LIMITS.MEMBER_PHONE);
    if (!cleanPhone) {
      throw new Error(
        lang === 'om'
          ? 'Lakkoofsi bilbilaa dirqama barbaachisaadha.'
          : 'Primary phone number is required.'
      );
    }

    const dup = findDuplicateMember(
      members,
      cleanPhone,
      targetMember.memberId,
      targetMember.id
    );
    if (dup) {
      throw new Error(
        lang === 'om'
          ? `Lakkoofsi bilbilaa "${cleanPhone}" duraanuu galmaa’eera (${dup.existing.fullName}).`
          : `Phone number "${cleanPhone}" is already registered to ${dup.existing.fullName}.`
      );
    }

    const updatePayload: Record<string, unknown> = {
      phoneNumber: cleanPhone,
      altPhoneNumber: (updates.altPhoneNumber ?? targetMember.altPhoneNumber ?? '')
        .trim()
        .slice(0, SCHEMA_LIMITS.MEMBER_PHONE),
      email: (updates.email ?? targetMember.email ?? '')
        .trim()
        .slice(0, SCHEMA_LIMITS.MEMBER_EMAIL),
      city: (updates.city ?? targetMember.city ?? '')
        .trim()
        .slice(0, SCHEMA_LIMITS.MEMBER_CITY),
      kebele: (updates.kebele ?? targetMember.kebele ?? '')
        .trim()
        .slice(0, SCHEMA_LIMITS.MEMBER_KEBELE),
      halqa: (updates.halqa ?? targetMember.halqa ?? '')
        .trim()
        .slice(0, SCHEMA_LIMITS.MEMBER_HALQA),
      telegramUsername: (updates.telegramUsername ?? targetMember.telegramUsername ?? '')
        .trim()
        .slice(0, SCHEMA_LIMITS.MEMBER_TELEGRAM),
      whatsappPhone: (updates.whatsappPhone ?? targetMember.whatsappPhone ?? '')
        .trim()
        .slice(0, SCHEMA_LIMITS.MEMBER_PHONE),
      gender: updates.gender ?? targetMember.gender ?? 'unspecified',
      notes: (updates.notes ?? targetMember.notes ?? '')
        .trim()
        .slice(0, SCHEMA_LIMITS.MEMBER_NOTES),
      updatedAt: now,
    };

    if (isFinanceOfficer && updates.memberAccountEmail !== undefined) {
      updatePayload.memberAccountEmail = updates.memberAccountEmail
        .trim()
        .toLowerCase()
        .slice(0, SCHEMA_LIMITS.MEMBER_EMAIL);
    }

    const path = `members/${targetMember.id}`;
    try {
      await updateDoc(doc(db, 'members', targetMember.id), updatePayload);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }

    await recordAuditLog({
      action: 'member_updated',
      targetType: 'member',
      targetId: targetMember.memberId,
      targetLabel: targetMember.fullName,
      details: `Quick Fill update: phone=${cleanPhone}${
        updatePayload.email ? `, email=${String(updatePayload.email)}` : ''
      }${updatePayload.city ? `, city=${String(updatePayload.city)}` : ''}`,
    });
  };

  type BatchOp =
    | { type: 'set'; ref: DocumentReference; data: Record<string, unknown> }
    | { type: 'update'; ref: DocumentReference; data: Record<string, unknown> }
    | { type: 'delete'; ref: DocumentReference };

  const commitOpsInChunks = async (
    ops: BatchOp[],
    opType: OperationType,
    pathLabel: string
  ) => {
    const CHUNK_SIZE = 350;
    for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
      const slice = ops.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const op of slice) {
        if (op.type === 'set') {
          batch.set(op.ref, op.data);
        } else if (op.type === 'update') {
          batch.update(op.ref, op.data);
        } else {
          batch.delete(op.ref);
        }
      }
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, opType, pathLabel);
      }
    }
  };

  const handleBulkImportMembers = async (importedMembers: NewMemberInput[]) => {
    if (!user || isReadOnly || importedMembers.length === 0) return;
    const now = new Date().toISOString();
    const stamp = Date.now().toString(36);
    const currentEth = getCurrentEthiopianDate();
    const actorEmail = (user.email || user.uid).slice(0, SCHEMA_LIMITS.ADMIN_EMAIL);
    const actorName = (user.displayName || actorEmail).slice(0, SCHEMA_LIMITS.MEMBER_FULL_NAME);

    const ops: BatchOp[] = [];
    const existingByCode = new Map<string, Member>();
    members.forEach((m) => existingByCode.set(m.memberId.trim().toUpperCase(), m));

    const updatedMemberMap = new Map<string, Member>();
    members.forEach((m) => updatedMemberMap.set(m.memberId, m));

    const pledgeByMemberCode = new Map<string, MonthlyPledge>();
    pledges.forEach((p) => {
      const prev = pledgeByMemberCode.get(p.memberId);
      if (!prev || p.status === 'active') {
        pledgeByMemberCode.set(p.memberId, p);
      }
    });

    const contribById = new Map<string, Contribution>();
    contributions.forEach((c) => contribById.set(c.id, c));

    const addedPledgeHistory: PledgeHistoryEntry[] = [];
    const affectedPeriods = new Map<
      string,
      { memberId: string; ethiopianMonth: string; ethiopianYear: number }
    >();

    let createdMemberCount = 0;
    let updatedMemberCount = 0;
    let paidMonthEntriesCount = 0;

    importedMembers.forEach((m, idx) => {
      const cleanMemberCode = m.memberId.trim().slice(0, SCHEMA_LIMITS.MEMBER_CODE);
      const upperCode = cleanMemberCode.toUpperCase();
      const existingMember = existingByCode.get(upperCode);
      const canonicalMemberId = existingMember ? existingMember.memberId : cleanMemberCode;

      const resolvedPhone =
        m.phoneNumber === 'N/A' &&
        existingMember?.phoneNumber &&
        existingMember.phoneNumber !== 'N/A'
          ? existingMember.phoneNumber
          : m.phoneNumber;
      const resolvedEmail = (m.email || existingMember?.email || '').slice(
        0,
        SCHEMA_LIMITS.MEMBER_EMAIL
      );
      const resolvedCity = (m.city || existingMember?.city || '').slice(
        0,
        SCHEMA_LIMITS.MEMBER_CITY
      );
      const cleanFullName = m.fullName.slice(0, SCHEMA_LIMITS.MEMBER_FULL_NAME);
      const cleanPledgeAmount = Math.max(0, Number(m.monthlyPledgeETB) || 0);

      if (existingMember) {
        updatedMemberCount += 1;
        const memberUpdatePayload: Record<string, unknown> = {
          fullName: cleanFullName,
          phoneNumber: resolvedPhone.slice(0, SCHEMA_LIMITS.MEMBER_PHONE),
          email: resolvedEmail,
          monthlyPledgeETB: cleanPledgeAmount,
          status: m.status,
          category: m.category || 'other',
          city: resolvedCity,
          updatedAt: now,
        };
        if (isFinanceOfficer && m.registrationDate) {
          memberUpdatePayload.registrationDate = m.registrationDate.slice(0, 64);
        }
        ops.push({
          type: 'update',
          ref: doc(db, 'members', existingMember.id),
          data: memberUpdatePayload,
        });
        updatedMemberMap.set(canonicalMemberId, {
          ...existingMember,
          fullName: cleanFullName,
          phoneNumber: resolvedPhone.slice(0, SCHEMA_LIMITS.MEMBER_PHONE),
          email: resolvedEmail,
          monthlyPledgeETB: cleanPledgeAmount,
          status: m.status,
          category: m.category || 'other',
          city: resolvedCity,
          registrationDate:
            isFinanceOfficer && m.registrationDate
              ? m.registrationDate.slice(0, 64)
              : existingMember.registrationDate,
          updatedAt: now,
        });
      } else {
        createdMemberCount += 1;
        const memberDocId = sanitizeDocId(`${canonicalMemberId}-${stamp}-${idx}`);
        const newMemberDoc = {
          fullName: cleanFullName,
          phoneNumber: resolvedPhone.slice(0, SCHEMA_LIMITS.MEMBER_PHONE),
          email: resolvedEmail,
          memberId: canonicalMemberId,
          monthlyPledgeETB: cleanPledgeAmount,
          status: m.status,
          category: m.category || 'other',
          city: resolvedCity,
          registrationDate: (m.registrationDate || now.slice(0, 10)).slice(0, 64),
          createdBy: user.uid,
          createdByEmail: actorEmail,
          createdAt: now,
          updatedAt: now,
        };
        ops.push({
          type: 'set',
          ref: doc(db, 'members', memberDocId),
          data: newMemberDoc,
        });
        updatedMemberMap.set(canonicalMemberId, {
          id: memberDocId,
          ...newMemberDoc,
        });
      }

      // Sync monthly pledge for Finance Officers / Admins / Owners
      let activePledge = pledgeByMemberCode.get(canonicalMemberId) || null;
      if (isFinanceOfficer && cleanPledgeAmount > 0) {
        const pledgeDocId = sanitizeDocId(`PLG-${canonicalMemberId}`);
        const existingPledgeByDocId = pledges.find((p) => p.id === pledgeDocId) || null;
        const targetPledge = activePledge || existingPledgeByDocId;
        const paidYears = (m.paidMonths || []).map((pm) => pm.ethiopianYear);
        const startYear = paidYears.length > 0 ? Math.min(...paidYears) : currentEth.year;

        if (targetPledge) {
          if (
            targetPledge.monthlyAmountETB !== cleanPledgeAmount ||
            targetPledge.memberName !== cleanFullName
          ) {
            ops.push({
              type: 'update',
              ref: doc(db, 'monthly_pledges', targetPledge.id),
              data: {
                memberName: cleanFullName,
                monthlyAmountETB: cleanPledgeAmount,
                updatedAt: now,
              },
            });
            if (targetPledge.monthlyAmountETB !== cleanPledgeAmount) {
              const histId = sanitizeDocId(`plgh-${stamp}-${idx}-${Math.random().toString(36).slice(2, 5)}`);
              const histData = {
                pledgeId: targetPledge.id.slice(0, SCHEMA_LIMITS.DOC_ID),
                pledgeReference: targetPledge.pledgeReference.slice(0, SCHEMA_LIMITS.PLEDGE_REF),
                memberId: canonicalMemberId,
                memberName: cleanFullName,
                changeType: 'amended' as PledgeChangeType,
                previousAmountETB: targetPledge.monthlyAmountETB,
                newAmountETB: cleanPledgeAmount,
                previousStatus: targetPledge.status,
                newStatus: targetPledge.status,
                effectiveMonth: ETHIOPIAN_MONTHS[0],
                effectiveYear: startYear,
                reason: 'Updated via Bulk CSV Import'.slice(0, SCHEMA_LIMITS.PLEDGE_REASON),
                changedBy: user.uid,
                changedByEmail: actorEmail,
                createdAt: now,
              };
              ops.push({
                type: 'set',
                ref: doc(db, 'pledge_history', histId),
                data: histData,
              });
              addedPledgeHistory.push({ id: histId, ...histData });
            }
          }
          activePledge = {
            ...targetPledge,
            memberName: cleanFullName,
            monthlyAmountETB: cleanPledgeAmount,
            updatedAt: now,
          };
          pledgeByMemberCode.set(canonicalMemberId, activePledge);
        } else {
          const pledgeRef = `ALF-PLG-${canonicalMemberId}`.slice(0, SCHEMA_LIMITS.PLEDGE_REF);
          const newPledgeData: Omit<MonthlyPledge, 'id'> = {
            pledgeReference: pledgeRef,
            memberId: canonicalMemberId,
            memberName: cleanFullName,
            monthlyAmountETB: cleanPledgeAmount,
            startMonth: ETHIOPIAN_MONTHS[0],
            startYear,
            durationType: 'ongoing',
            paymentFrequency: 'monthly',
            preferredPaymentMethod: 'bank_transfer',
            registrationDate: now.slice(0, 10),
            status: 'active',
            notes: 'Imported via Bulk CSV'.slice(0, SCHEMA_LIMITS.PLEDGE_NOTES),
            createdBy: user.uid,
            createdByName: actorName,
            createdAt: now,
            updatedAt: now,
          };
          ops.push({
            type: 'set',
            ref: doc(db, 'monthly_pledges', pledgeDocId),
            data: newPledgeData as unknown as Record<string, unknown>,
          });
          const histId = sanitizeDocId(`plgh-${stamp}-${idx}-${Math.random().toString(36).slice(2, 5)}`);
          const histData = {
            pledgeId: pledgeDocId,
            pledgeReference: pledgeRef,
            memberId: canonicalMemberId,
            memberName: cleanFullName,
            changeType: 'created' as PledgeChangeType,
            previousAmountETB: 0,
            newAmountETB: cleanPledgeAmount,
            newStatus: 'active' as PledgeStatus,
            effectiveMonth: ETHIOPIAN_MONTHS[0],
            effectiveYear: startYear,
            reason: 'Initial pledge via Bulk CSV Import'.slice(0, SCHEMA_LIMITS.PLEDGE_REASON),
            changedBy: user.uid,
            changedByEmail: actorEmail,
            createdAt: now,
          };
          ops.push({
            type: 'set',
            ref: doc(db, 'pledge_history', histId),
            data: histData,
          });
          addedPledgeHistory.push({ id: histId, ...histData });
          activePledge = { id: pledgeDocId, ...newPledgeData };
          pledgeByMemberCode.set(canonicalMemberId, activePledge);
        }
      }

      // Upsert paid monthly contributions from CSV Ethiopian month columns
      const paidMonths = m.paidMonths || [];
      for (const pm of paidMonths) {
        if (!Number.isFinite(pm.amountETB) || pm.amountETB <= 0) continue;
        paidMonthEntriesCount += 1;
        const monthIdx = Math.max(0, getEthiopianMonthIndex(pm.ethiopianMonth)) + 1;
        const monthPadded = String(monthIdx).padStart(2, '0');
        const contribDocId = sanitizeDocId(
          `CSV-${canonicalMemberId}-${pm.ethiopianYear}-${monthPadded}`
        );
        const shortCode = canonicalMemberId.replace(/^ALF-/i, '').slice(0, 18);
        const recNo = `ALF-CSV-${shortCode}-${pm.ethiopianYear}-${monthPadded}`.slice(
          0,
          SCHEMA_LIMITS.CONTRIBUTION_RECEIPT
        );
        const existingContrib =
          contribById.get(contribDocId) ||
          contributions.find(
            (c) =>
              c.status !== 'voided' &&
              c.memberId === canonicalMemberId &&
              c.ethiopianYear === pm.ethiopianYear &&
              c.ethiopianMonth === pm.ethiopianMonth &&
              c.receiptNumber === recNo
          );

        const nextStatus: ContributionStatus = isFinanceOfficer ? 'completed' : 'pending';
        if (existingContrib) {
          const updateFields: Record<string, unknown> = {
            amountETB: pm.amountETB,
            ethiopianMonth: pm.ethiopianMonth.slice(0, SCHEMA_LIMITS.CONTRIBUTION_MONTH),
            ethiopianYear: pm.ethiopianYear,
            paymentMethod: existingContrib.paymentMethod || 'bank_transfer',
            notes: 'Updated via Bulk CSV paid months'.slice(0, SCHEMA_LIMITS.CONTRIBUTION_NOTES),
            updatedAt: now,
          };
          if (isFinanceOfficer) {
            updateFields.memberName = cleanFullName.slice(0, SCHEMA_LIMITS.CONTRIBUTION_MEMBER_NAME);
            updateFields.status = nextStatus;
            updateFields.verifiedBy = user.uid;
            updateFields.verifiedByName = actorName;
            updateFields.verifiedAt = now;
            if (activePledge?.id) {
              updateFields.pledgeId = activePledge.id.slice(0, SCHEMA_LIMITS.DOC_ID);
            }
          }
          ops.push({
            type: 'update',
            ref: doc(db, 'contributions', existingContrib.id),
            data: updateFields,
          });
          contribById.set(existingContrib.id, {
            ...existingContrib,
            memberName: isFinanceOfficer ? cleanFullName : existingContrib.memberName,
            amountETB: pm.amountETB,
            status: isFinanceOfficer ? nextStatus : existingContrib.status,
            updatedAt: now,
          });
        } else {
          const newContribData: Omit<Contribution, 'id'> = {
            memberId: canonicalMemberId.slice(0, SCHEMA_LIMITS.CONTRIBUTION_MEMBER_ID),
            memberName: cleanFullName.slice(0, SCHEMA_LIMITS.CONTRIBUTION_MEMBER_NAME),
            receiptNumber: recNo,
            amountETB: pm.amountETB,
            ethiopianMonth: pm.ethiopianMonth.slice(0, SCHEMA_LIMITS.CONTRIBUTION_MONTH),
            ethiopianYear: pm.ethiopianYear,
            paymentMethod: 'bank_transfer',
            notes: 'Imported via Bulk CSV paid months'.slice(0, SCHEMA_LIMITS.CONTRIBUTION_NOTES),
            paymentDate: now.slice(0, 10),
            recordedBy: user.uid,
            status: nextStatus,
            createdAt: now,
            updatedAt: now,
            ...(activePledge?.id ? { pledgeId: activePledge.id.slice(0, SCHEMA_LIMITS.DOC_ID) } : {}),
            ...(isFinanceOfficer
              ? {
                  verifiedBy: user.uid,
                  verifiedByName: actorName,
                  verifiedAt: now,
                }
              : {}),
          };
          ops.push({
            type: 'set',
            ref: doc(db, 'contributions', contribDocId),
            data: newContribData as unknown as Record<string, unknown>,
          });
          contribById.set(contribDocId, {
            id: contribDocId,
            ...newContribData,
          });
        }

        const periodKey = `${canonicalMemberId}::${pm.ethiopianYear}::${pm.ethiopianMonth}`;
        affectedPeriods.set(periodKey, {
          memberId: canonicalMemberId,
          ethiopianMonth: pm.ethiopianMonth,
          ethiopianYear: pm.ethiopianYear,
        });
      }
    });

    // Recompute monthly obligations cleanly for all affected (member, year, month) periods
    if (isFinanceOfficer && affectedPeriods.size > 0) {
      const mergedContributions = Array.from(contribById.values());
      const mergedHistory = [...pledgeHistory, ...addedPledgeHistory];

      for (const period of affectedPeriods.values()) {
        const targetMember = updatedMemberMap.get(period.memberId);
        if (!targetMember) continue;
        const targetPledge = pledgeByMemberCode.get(period.memberId) || null;
        const existingOb =
          obligations.find(
            (ob) =>
              ob.memberId === period.memberId &&
              ob.ethiopianYear === period.ethiopianYear &&
              ob.ethiopianMonth === period.ethiopianMonth
          ) || null;

        const computed = computeMemberPeriodObligation({
          member: targetMember,
          pledge: targetPledge,
          pledgeHistory: mergedHistory,
          existingObligation: existingOb,
          contributions: mergedContributions,
          ethiopianYear: period.ethiopianYear,
          ethiopianMonth: period.ethiopianMonth,
        });

        const obDocId =
          existingOb?.id ||
          buildObligationDocId(period.memberId, period.ethiopianYear, period.ethiopianMonth);

        if (existingOb) {
          ops.push({
            type: 'update',
            ref: doc(db, 'monthly_obligations', obDocId),
            data: {
              memberName: targetMember.fullName.slice(0, SCHEMA_LIMITS.MEMBER_FULL_NAME),
              ...(targetPledge?.id ? { pledgeId: targetPledge.id.slice(0, SCHEMA_LIMITS.DOC_ID) } : {}),
              ...(targetPledge?.pledgeReference
                ? { pledgeReference: targetPledge.pledgeReference.slice(0, SCHEMA_LIMITS.PLEDGE_REF) }
                : {}),
              expectedAmountETB: computed.expectedAmountETB,
              paidAmountETB: computed.paidAmountETB,
              pendingAmountETB: computed.pendingAmountETB,
              remainingAmountETB: computed.remainingAmountETB,
              status: computed.status,
              updatedAt: now,
            },
          });
        } else {
          ops.push({
            type: 'set',
            ref: doc(db, 'monthly_obligations', obDocId),
            data: {
              memberId: targetMember.memberId.slice(0, SCHEMA_LIMITS.MEMBER_CODE),
              memberName: targetMember.fullName.slice(0, SCHEMA_LIMITS.MEMBER_FULL_NAME),
              ...(targetPledge?.id ? { pledgeId: targetPledge.id.slice(0, SCHEMA_LIMITS.DOC_ID) } : {}),
              ...(targetPledge?.pledgeReference
                ? { pledgeReference: targetPledge.pledgeReference.slice(0, SCHEMA_LIMITS.PLEDGE_REF) }
                : {}),
              ethiopianMonth: period.ethiopianMonth.slice(0, SCHEMA_LIMITS.CONTRIBUTION_MONTH),
              ethiopianYear: period.ethiopianYear,
              expectedAmountETB: computed.expectedAmountETB,
              paidAmountETB: computed.paidAmountETB,
              pendingAmountETB: computed.pendingAmountETB,
              remainingAmountETB: computed.remainingAmountETB,
              status: computed.status,
              createdBy: user.uid,
              createdAt: now,
              updatedAt: now,
            },
          });
        }
      }
    }

    const maxSeqAfterImport = Math.max(
      memberSequence,
      getHighestMemberCodeSequence(Array.from(updatedMemberMap.values()))
    );
    if (maxSeqAfterImport > memberSequence) {
      ops.push({
        type: 'set',
        ref: doc(db, 'counters', 'member_sequence'),
        data: {
          lastSequence: Math.min(1000000, maxSeqAfterImport),
          updatedBy: user.uid,
          updatedAt: now,
        },
      });
    }

    const auditPayload = buildAuditPayload({
      action: 'member_created',
      targetType: 'member',
      targetId: 'bulk-csv-import',
      targetLabel: `Bulk CSV Sync (${createdMemberCount} new, ${updatedMemberCount} updated)`,
      details: `${paidMonthEntriesCount} paid month entries synced · IDs: ${importedMembers
        .slice(0, 4)
        .map((m) => m.memberId)
        .join(', ')}${importedMembers.length > 4 ? '...' : ''}`,
    });
    if (auditPayload) {
      const logId = sanitizeDocId(`log-${stamp}-${Math.random().toString(36).slice(2, 7)}`);
      ops.push({
        type: 'set',
        ref: doc(db, 'audit_logs', logId),
        data: auditPayload,
      });
    }

    await commitOpsInChunks(ops, OperationType.WRITE, 'members');
  };

  const handleResequenceMemberCodes = async (): Promise<number> => {
    if (!user || !canDelete) return 0;
    const plan = computeMemberCodeResequencePlan(members);
    if (plan.length === 0) return 0;

    const now = new Date().toISOString();
    const stamp = Date.now().toString(36);
    const codeMap = new Map<string, string>();
    plan.forEach((ch) => codeMap.set(ch.oldCode, ch.newCode));

    const obDeleteOps: BatchOp[] = [];
    const writeOps: BatchOp[] = [];

    plan.forEach((ch) => {
      writeOps.push({
        type: 'update',
        ref: doc(db, 'members', ch.member.id),
        data: {
          memberId: ch.newCode.slice(0, SCHEMA_LIMITS.MEMBER_CODE),
          updatedAt: now,
        },
      });
    });

    contributions.forEach((c) => {
      const nextCode = codeMap.get(c.memberId);
      if (nextCode) {
        writeOps.push({
          type: 'update',
          ref: doc(db, 'contributions', c.id),
          data: {
            memberId: nextCode.slice(0, SCHEMA_LIMITS.CONTRIBUTION_MEMBER_ID),
            updatedAt: now,
          },
        });
      }
    });

    pledges.forEach((p) => {
      const nextCode = codeMap.get(p.memberId);
      if (nextCode) {
        writeOps.push({
          type: 'update',
          ref: doc(db, 'monthly_pledges', p.id),
          data: {
            memberId: nextCode.slice(0, SCHEMA_LIMITS.MEMBER_CODE),
            updatedAt: now,
          },
        });
      }
    });

    obligations.forEach((ob) => {
      const nextCode = codeMap.get(ob.memberId);
      if (nextCode) {
        obDeleteOps.push({
          type: 'delete',
          ref: doc(db, 'monthly_obligations', ob.id),
        });
        const newObId = buildObligationDocId(nextCode, ob.ethiopianYear, ob.ethiopianMonth);
        writeOps.push({
          type: 'set',
          ref: doc(db, 'monthly_obligations', newObId),
          data: {
            memberId: nextCode.slice(0, SCHEMA_LIMITS.MEMBER_CODE),
            memberName: ob.memberName.slice(0, SCHEMA_LIMITS.MEMBER_FULL_NAME),
            ...(ob.pledgeId ? { pledgeId: ob.pledgeId.slice(0, SCHEMA_LIMITS.DOC_ID) } : {}),
            ...(ob.pledgeReference
              ? { pledgeReference: ob.pledgeReference.slice(0, SCHEMA_LIMITS.PLEDGE_REF) }
              : {}),
            ethiopianMonth: ob.ethiopianMonth.slice(0, SCHEMA_LIMITS.CONTRIBUTION_MONTH),
            ethiopianYear: ob.ethiopianYear,
            expectedAmountETB: ob.expectedAmountETB,
            paidAmountETB: ob.paidAmountETB,
            pendingAmountETB: ob.pendingAmountETB,
            remainingAmountETB: ob.remainingAmountETB,
            status: ob.status,
            createdBy: user.uid,
            createdAt: ob.createdAt || now,
            updatedAt: now,
          },
        });
      }
    });

    const summaryDetails = plan
      .slice(0, 6)
      .map((ch) => `${ch.oldCode}->${ch.newCode}`)
      .join(', ');
    const auditPayload = buildAuditPayload({
      action: 'member_updated',
      targetType: 'member',
      targetId: 'resequence-member-codes',
      targetLabel: `Re-sequenced ${plan.length} member code(s)`,
      details: `${summaryDetails}${plan.length > 6 ? ` (+${plan.length - 6} more)` : ''}`,
    });
    if (auditPayload) {
      const logId = sanitizeDocId(`log-${stamp}-${Math.random().toString(36).slice(2, 7)}`);
      writeOps.push({
        type: 'set',
        ref: doc(db, 'audit_logs', logId),
        data: auditPayload,
      });
    }

    writeOps.push({
      type: 'set',
      ref: doc(db, 'counters', 'member_sequence'),
      data: {
        lastSequence: Math.min(1000000, members.length),
        updatedBy: user.uid,
        updatedAt: now,
      },
    });

    if (obDeleteOps.length > 0) {
      await commitOpsInChunks(obDeleteOps, OperationType.DELETE, 'monthly_obligations');
    }
    if (writeOps.length > 0) {
      await commitOpsInChunks(writeOps, OperationType.WRITE, 'members');
    }
    return plan.length;
  };

  const handleSetAllPaymentMethodBankTransfer = async (): Promise<{
    contributionsUpdated: number;
    pledgesUpdated: number;
  }> => {
    if (!user || !isFinanceOfficer) {
      return { contributionsUpdated: 0, pledgesUpdated: 0 };
    }
    const plan = computeBankTransferMigrationPlan(contributions, pledges);
    if (plan.totalToUpdate === 0) {
      return { contributionsUpdated: 0, pledgesUpdated: 0 };
    }

    const now = new Date().toISOString();
    const stamp = Date.now().toString(36);

    if (plan.contributionIds.length > 0) {
      const contribOps: BatchOp[] = plan.contributionIds.map((id) => ({
        type: 'update',
        ref: doc(db, 'contributions', id),
        data: {
          paymentMethod: 'bank_transfer',
          updatedAt: now,
        },
      }));
      await commitOpsInChunks(contribOps, OperationType.UPDATE, 'contributions');
    }

    if (plan.pledgeIds.length > 0) {
      const pledgeOps: BatchOp[] = plan.pledgeIds.map((id) => ({
        type: 'update',
        ref: doc(db, 'monthly_pledges', id),
        data: {
          preferredPaymentMethod: 'bank_transfer',
          updatedAt: now,
        },
      }));
      await commitOpsInChunks(pledgeOps, OperationType.UPDATE, 'monthly_pledges');
    }

    const auditPayload = buildAuditPayload({
      action: 'contribution_updated',
      targetType: 'contribution',
      targetId: `bank-transfer-sync-${stamp}`,
      targetLabel: `Set ${plan.totalToUpdate} recorded item(s) to Bank Transfer`,
      details: `${plan.contributionIds.length} contribution(s) & ${plan.pledgeIds.length} pledge(s) updated to bank_transfer`,
    });
    if (auditPayload) {
      await commitOpsInChunks(
        [
          {
            type: 'set',
            ref: doc(db, 'audit_logs', sanitizeDocId(`log-${stamp}-${Math.random().toString(36).slice(2, 7)}`)),
            data: auditPayload,
          },
        ],
        OperationType.CREATE,
        'audit_logs'
      );
    }

    return {
      contributionsUpdated: plan.contributionIds.length,
      pledgesUpdated: plan.pledgeIds.length,
    };
  };

  useEffect(() => {
    if (
      !authReady ||
      !user ||
      !roleResolved ||
      !isFinanceOfficer ||
      dataLoading ||
      !serverSyncReady ||
      !isOnline ||
      autoBankMigrationStartedRef.current
    ) {
      return;
    }

    const storageKey = `alfurqaan_bank_transfer_v1_${user.uid}`;
    if (localStorage.getItem(storageKey) === 'done') {
      return;
    }

    const plan = computeBankTransferMigrationPlan(contributions, pledges);
    if (plan.totalToUpdate === 0) {
      localStorage.setItem(storageKey, 'done');
      return;
    }

    autoBankMigrationStartedRef.current = true;
    void (async () => {
      await handleSetAllPaymentMethodBankTransfer();
      localStorage.setItem(storageKey, 'done');
    })();
  }, [
    authReady,
    user,
    roleResolved,
    isFinanceOfficer,
    dataLoading,
    serverSyncReady,
    isOnline,
    contributions,
    pledges,
  ]);

  useEffect(() => {
    if (
      !authReady ||
      !user ||
      !roleResolved ||
      dataLoading ||
      !pendingGuestMemberDraft ||
      savingGuestDraftRef.current
    ) {
      return;
    }

    if (isReadOnly) {
      setPendingGuestMemberDraft(null);
      setGuestAuthStepOpen(false);
      setActiveTab('members');
      setEditingMember(null);
      setMemberModalOpen(true);
      return;
    }

    savingGuestDraftRef.current = true;
    const draft = pendingGuestMemberDraft;
    void (async () => {
      try {
        await handleSaveMember(draft.data, { isAutoCode: true });
        setActiveTab('members');
        setMemberModalOpen(false);
        setEditingMember(null);
        clearRegisterQueryParam();
      } catch {
        setGuestAuthStepOpen(false);
        setPendingGuestMemberDraft(null);
        setActiveTab('members');
        setEditingMember(null);
        setMemberModalOpen(true);
      } finally {
        savingGuestDraftRef.current = false;
      }
    })();
  }, [authReady, user, roleResolved, dataLoading, isReadOnly, pendingGuestMemberDraft]);

  const handleDeleteMember = async (member: Member) => {
    if (!canDelete) return;
    const path = `members/${member.id}`;
    try {
      await deleteDoc(doc(db, 'members', member.id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
    await recordAuditLog({
      action: 'member_deleted',
      targetType: 'member',
      targetId: member.memberId,
      targetLabel: member.fullName,
      details: `${member.phoneNumber} · ${member.status}`,
    });
  };

  // Monthly Pledge Mutations
  const handleSavePledge = async (data: SavePledgePayload) => {
    if (!user || !isFinanceOfficer) {
      throw new Error('Only Finance Officer, Admin, or Owner can manage monthly pledges.');
    }

    const now = new Date().toISOString();
    const stamp = Date.now().toString(36);
    const actorEmail = (user.email || user.uid).slice(0, SCHEMA_LIMITS.ADMIN_EMAIL);
    const actorName = (user.displayName || actorEmail).slice(0, SCHEMA_LIMITS.MEMBER_FULL_NAME);
    const batch = writeBatch(db);
    const matchedMember = members.find((m) => m.memberId === data.memberId);

    if (data.existingPledgeId) {
      const existing = pledges.find((p) => p.id === data.existingPledgeId);
      if (!existing) throw new Error('Target pledge not found.');

      const pledgeUpdate: Record<string, unknown> = {
        monthlyAmountETB: data.monthlyAmountETB,
        durationType: data.durationType,
        preferredPaymentMethod: data.preferredPaymentMethod,
        registrationDate: data.registrationDate.slice(0, 64),
        notes: (data.notes || '').slice(0, SCHEMA_LIMITS.PLEDGE_NOTES),
        updatedAt: now,
      };
      if (data.durationType === 'fixed' && data.durationMonths && data.durationMonths > 0) {
        pledgeUpdate.durationMonths = data.durationMonths;
      }

      batch.update(doc(db, 'monthly_pledges', existing.id), pledgeUpdate);

      const historyId = sanitizeDocId(`plgh-${stamp}-${Math.random().toString(36).slice(2, 6)}`);
      batch.set(doc(db, 'pledge_history', historyId), {
        pledgeId: existing.id.slice(0, SCHEMA_LIMITS.DOC_ID),
        pledgeReference: existing.pledgeReference.slice(0, SCHEMA_LIMITS.PLEDGE_REF),
        memberId: existing.memberId.slice(0, SCHEMA_LIMITS.MEMBER_CODE),
        memberName: existing.memberName.slice(0, SCHEMA_LIMITS.MEMBER_FULL_NAME),
        changeType: 'amended' as PledgeChangeType,
        previousAmountETB: existing.monthlyAmountETB,
        newAmountETB: data.monthlyAmountETB,
        previousStatus: existing.status,
        newStatus: existing.status,
        effectiveMonth: data.effectiveMonth.slice(0, SCHEMA_LIMITS.CONTRIBUTION_MONTH),
        effectiveYear: data.effectiveYear,
        reason: (data.reason || 'Pledge amended').slice(0, SCHEMA_LIMITS.PLEDGE_REASON),
        changedBy: user.uid,
        changedByEmail: actorEmail,
        createdAt: now,
      });

      if (matchedMember) {
        batch.update(doc(db, 'members', matchedMember.id), {
          monthlyPledgeETB: data.monthlyAmountETB,
          updatedAt: now,
        });
      }

      // If an unpaid obligation already exists for the effective month with zero payments, update its expected amount cleanly
      const effOb = obligations.find(
        (ob) =>
          ob.memberId === existing.memberId &&
          ob.ethiopianYear === data.effectiveYear &&
          ob.ethiopianMonth === data.effectiveMonth
      );
      if (effOb && effOb.paidAmountETB === 0 && effOb.pendingAmountETB === 0) {
        batch.update(doc(db, 'monthly_obligations', effOb.id), {
          expectedAmountETB: data.monthlyAmountETB,
          remainingAmountETB: data.monthlyAmountETB,
          updatedAt: now,
        });
      }

      const notifId = sanitizeDocId(`notif-${stamp}-${Math.random().toString(36).slice(2, 6)}`);
      batch.set(doc(db, 'notifications', notifId), {
        recipientMemberId: existing.memberId.slice(0, SCHEMA_LIMITS.MEMBER_CODE),
        recipientName: existing.memberName.slice(0, SCHEMA_LIMITS.MEMBER_FULL_NAME),
        eventType: 'pledge_amended',
        channel: 'website',
        title: `Pledge Amended: ${existing.pledgeReference}`.slice(
          0,
          SCHEMA_LIMITS.NOTIFICATION_TITLE
        ),
        message: `${existing.memberName} pledge updated from ${existing.monthlyAmountETB} to ${data.monthlyAmountETB} ETB effective ${data.effectiveMonth} ${data.effectiveYear}.`.slice(
          0,
          SCHEMA_LIMITS.NOTIFICATION_MESSAGE
        ),
        deliveryStatus: 'recorded',
        read: false,
        ethiopianMonth: data.effectiveMonth.slice(0, SCHEMA_LIMITS.CONTRIBUTION_MONTH),
        ethiopianYear: data.effectiveYear,
        createdBy: user.uid,
        createdAt: now,
      });

      const auditPayload = buildAuditPayload({
        action: 'pledge_amended',
        targetType: 'pledge',
        targetId: existing.pledgeReference,
        targetLabel: existing.memberName,
        details: `${existing.monthlyAmountETB} -> ${data.monthlyAmountETB} ETB (${data.effectiveMonth} ${data.effectiveYear}): ${data.reason || ''}`,
      });
      if (auditPayload) {
        const auditId = sanitizeDocId(`log-${stamp}-${Math.random().toString(36).slice(2, 7)}`);
        batch.set(doc(db, 'audit_logs', auditId), auditPayload);
      }

      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `monthly_pledges/${existing.id}`);
      }
      return;
    }

    // Creating a new pledge
    const duplicateActive = pledges.some(
      (p) => p.memberId === data.memberId && p.status === 'active'
    );
    if (duplicateActive) {
      throw new Error(t.pledges.duplicateWarning);
    }

    const pledgeDocId = sanitizeDocId(`${data.pledgeReference}-${stamp}`);
    const newPledgeDoc: Record<string, unknown> = {
      pledgeReference: data.pledgeReference.slice(0, SCHEMA_LIMITS.PLEDGE_REF),
      memberId: data.memberId.slice(0, SCHEMA_LIMITS.MEMBER_CODE),
      memberName: data.memberName.slice(0, SCHEMA_LIMITS.MEMBER_FULL_NAME),
      monthlyAmountETB: data.monthlyAmountETB,
      startMonth: data.startMonth.slice(0, SCHEMA_LIMITS.CONTRIBUTION_MONTH),
      startYear: data.startYear,
      durationType: data.durationType,
      paymentFrequency: 'monthly',
      preferredPaymentMethod: data.preferredPaymentMethod,
      registrationDate: data.registrationDate.slice(0, 64),
      status: 'active',
      notes: (data.notes || '').slice(0, SCHEMA_LIMITS.PLEDGE_NOTES),
      createdBy: user.uid,
      createdByName: actorName,
      createdAt: now,
      updatedAt: now,
    };
    if (data.durationType === 'fixed' && data.durationMonths && data.durationMonths > 0) {
      newPledgeDoc.durationMonths = data.durationMonths;
    }

    batch.set(doc(db, 'monthly_pledges', pledgeDocId), newPledgeDoc);

    const historyId = sanitizeDocId(`plgh-${stamp}-${Math.random().toString(36).slice(2, 6)}`);
    batch.set(doc(db, 'pledge_history', historyId), {
      pledgeId: pledgeDocId,
      pledgeReference: data.pledgeReference.slice(0, SCHEMA_LIMITS.PLEDGE_REF),
      memberId: data.memberId.slice(0, SCHEMA_LIMITS.MEMBER_CODE),
      memberName: data.memberName.slice(0, SCHEMA_LIMITS.MEMBER_FULL_NAME),
      changeType: 'created' as PledgeChangeType,
      previousAmountETB: 0,
      newAmountETB: data.monthlyAmountETB,
      newStatus: 'active',
      effectiveMonth: data.startMonth.slice(0, SCHEMA_LIMITS.CONTRIBUTION_MONTH),
      effectiveYear: data.startYear,
      reason: 'Initial monthly pledge commitment'.slice(0, SCHEMA_LIMITS.PLEDGE_REASON),
      changedBy: user.uid,
      changedByEmail: actorEmail,
      createdAt: now,
    });

    if (matchedMember) {
      batch.update(doc(db, 'members', matchedMember.id), {
        monthlyPledgeETB: data.monthlyAmountETB,
        updatedAt: now,
      });
    }

    const notifId = sanitizeDocId(`notif-${stamp}-${Math.random().toString(36).slice(2, 6)}`);
    batch.set(doc(db, 'notifications', notifId), {
      recipientMemberId: data.memberId.slice(0, SCHEMA_LIMITS.MEMBER_CODE),
      recipientName: data.memberName.slice(0, SCHEMA_LIMITS.MEMBER_FULL_NAME),
      eventType: 'pledge_registered',
      channel: 'website',
      title: `Pledge Registered: ${data.pledgeReference}`.slice(
        0,
        SCHEMA_LIMITS.NOTIFICATION_TITLE
      ),
      message: `${data.memberName} pledged ${data.monthlyAmountETB} ETB/month starting ${data.startMonth} ${data.startYear}.`.slice(
        0,
        SCHEMA_LIMITS.NOTIFICATION_MESSAGE
      ),
      deliveryStatus: 'recorded',
      read: false,
      ethiopianMonth: data.startMonth.slice(0, SCHEMA_LIMITS.CONTRIBUTION_MONTH),
      ethiopianYear: data.startYear,
      createdBy: user.uid,
      createdAt: now,
    });

    const auditPayload = buildAuditPayload({
      action: 'pledge_created',
      targetType: 'pledge',
      targetId: data.pledgeReference,
      targetLabel: data.memberName,
      details: `${data.monthlyAmountETB} ETB/mo · ${data.startMonth} ${data.startYear} · ${data.durationType}`,
    });
    if (auditPayload) {
      const auditId = sanitizeDocId(`log-${stamp}-${Math.random().toString(36).slice(2, 7)}`);
      batch.set(doc(db, 'audit_logs', auditId), auditPayload);
    }

    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `monthly_pledges/${pledgeDocId}`);
    }
  };

  const handleChangePledgeStatus = async (
    pledge: MonthlyPledge,
    nextStatus: PledgeStatus,
    reason: string
  ) => {
    if (!user || !isFinanceOfficer) return;
    const now = new Date().toISOString();
    const stamp = Date.now().toString(36);
    const currentEth = getCurrentEthiopianDate();
    const actorEmail = (user.email || user.uid).slice(0, SCHEMA_LIMITS.ADMIN_EMAIL);

    const changeType: PledgeChangeType =
      nextStatus === 'active'
        ? 'reactivated'
        : nextStatus === 'suspended'
        ? 'suspended'
        : nextStatus === 'completed'
        ? 'completed'
        : 'cancelled';

    const batch = writeBatch(db);
    batch.update(doc(db, 'monthly_pledges', pledge.id), {
      status: nextStatus,
      updatedAt: now,
    });

    const historyId = sanitizeDocId(`plgh-${stamp}-${Math.random().toString(36).slice(2, 6)}`);
    batch.set(doc(db, 'pledge_history', historyId), {
      pledgeId: pledge.id.slice(0, SCHEMA_LIMITS.DOC_ID),
      pledgeReference: pledge.pledgeReference.slice(0, SCHEMA_LIMITS.PLEDGE_REF),
      memberId: pledge.memberId.slice(0, SCHEMA_LIMITS.MEMBER_CODE),
      memberName: pledge.memberName.slice(0, SCHEMA_LIMITS.MEMBER_FULL_NAME),
      changeType,
      previousAmountETB: pledge.monthlyAmountETB,
      newAmountETB: nextStatus === 'active' ? pledge.monthlyAmountETB : 0,
      previousStatus: pledge.status,
      newStatus: nextStatus,
      effectiveMonth: currentEth.month,
      effectiveYear: currentEth.year,
      reason: (reason || changeType).slice(0, SCHEMA_LIMITS.PLEDGE_REASON),
      changedBy: user.uid,
      changedByEmail: actorEmail,
      createdAt: now,
    });

    const matchedMember = members.find((m) => m.memberId === pledge.memberId);
    if (matchedMember) {
      batch.update(doc(db, 'members', matchedMember.id), {
        monthlyPledgeETB: nextStatus === 'active' ? pledge.monthlyAmountETB : 0,
        updatedAt: now,
      });
    }

    const notifId = sanitizeDocId(`notif-${stamp}-${Math.random().toString(36).slice(2, 6)}`);
    batch.set(doc(db, 'notifications', notifId), {
      recipientMemberId: pledge.memberId.slice(0, SCHEMA_LIMITS.MEMBER_CODE),
      recipientName: pledge.memberName.slice(0, SCHEMA_LIMITS.MEMBER_FULL_NAME),
      eventType: 'pledge_status_changed',
      channel: 'website',
      title: `Pledge ${nextStatus.toUpperCase()}: ${pledge.pledgeReference}`.slice(
        0,
        SCHEMA_LIMITS.NOTIFICATION_TITLE
      ),
      message: `${pledge.memberName} pledge status changed to ${nextStatus}. ${reason}`.slice(
        0,
        SCHEMA_LIMITS.NOTIFICATION_MESSAGE
      ),
      deliveryStatus: 'recorded',
      read: false,
      ethiopianMonth: currentEth.month,
      ethiopianYear: currentEth.year,
      createdBy: user.uid,
      createdAt: now,
    });

    const auditPayload = buildAuditPayload({
      action: 'pledge_status_changed',
      targetType: 'pledge',
      targetId: pledge.pledgeReference,
      targetLabel: pledge.memberName,
      details: `${pledge.status} -> ${nextStatus}: ${reason}`,
    });
    if (auditPayload) {
      const auditId = sanitizeDocId(`log-${stamp}-${Math.random().toString(36).slice(2, 7)}`);
      batch.set(doc(db, 'audit_logs', auditId), auditPayload);
    }

    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `monthly_pledges/${pledge.id}`);
    }
  };

  // Monthly Obligation Generation (idempotent per member + month + year)
  const handleGenerateObligations = async (month: string, year: number): Promise<number> => {
    if (!user || !isFinanceOfficer) return 0;
    const now = new Date().toISOString();
    const stamp = Date.now().toString(36);

    const existingKeys = new Set(
      obligations
        .filter((ob) => ob.ethiopianYear === year && ob.ethiopianMonth === month)
        .map((ob) => ob.memberId)
    );

    const pledgeByMember = new Map<string, MonthlyPledge>();
    pledges.forEach((p) => {
      const prev = pledgeByMember.get(p.memberId);
      if (!prev || p.status === 'active') pledgeByMember.set(p.memberId, p);
    });

    const pendingWrites: { docId: string; payload: Record<string, unknown> }[] = [];

    for (const member of members) {
      if (existingKeys.has(member.memberId)) continue;
      const pledge = pledgeByMember.get(member.memberId) || null;
      if (pledge) {
        if (pledge.status !== 'active' || !isPeriodCoveredByPledge(pledge, year, month)) {
          continue;
        }
      } else if (
        member.status === 'suspended' ||
        member.monthlyPledgeETB <= 0
      ) {
        continue;
      }

      const computed = computeMemberPeriodObligation({
        member,
        pledge,
        pledgeHistory,
        existingObligation: null,
        contributions,
        ethiopianYear: year,
        ethiopianMonth: month,
      });

      if (computed.expectedAmountETB <= 0) continue;

      const docId = buildObligationDocId(member.memberId, year, month);
      pendingWrites.push({
        docId,
        payload: {
          memberId: member.memberId.slice(0, SCHEMA_LIMITS.MEMBER_CODE),
          memberName: member.fullName.slice(0, SCHEMA_LIMITS.MEMBER_FULL_NAME),
          ...(pledge?.id ? { pledgeId: pledge.id.slice(0, SCHEMA_LIMITS.DOC_ID) } : {}),
          ...(pledge?.pledgeReference
            ? { pledgeReference: pledge.pledgeReference.slice(0, SCHEMA_LIMITS.PLEDGE_REF) }
            : {}),
          ethiopianMonth: month.slice(0, SCHEMA_LIMITS.CONTRIBUTION_MONTH),
          ethiopianYear: year,
          expectedAmountETB: computed.expectedAmountETB,
          paidAmountETB: computed.paidAmountETB,
          pendingAmountETB: computed.pendingAmountETB,
          remainingAmountETB: computed.remainingAmountETB,
          status: computed.status,
          createdBy: user.uid,
          createdAt: now,
          updatedAt: now,
        },
      });
    }

    if (pendingWrites.length === 0) return 0;

    const CHUNK = 420;
    for (let i = 0; i < pendingWrites.length; i += CHUNK) {
      const slice = pendingWrites.slice(i, i + CHUNK);
      const batch = writeBatch(db);
      slice.forEach((item) => {
        batch.set(doc(db, 'monthly_obligations', item.docId), item.payload);
      });
      if (i === 0) {
        const auditPayload = buildAuditPayload({
          action: 'obligation_generated',
          targetType: 'obligation',
          targetId: `${year}-${month}`,
          targetLabel: `${month} ${year}`,
          details: `Generated ${pendingWrites.length} monthly member obligations`,
        });
        if (auditPayload) {
          const auditId = sanitizeDocId(`log-${stamp}-${Math.random().toString(36).slice(2, 7)}`);
          batch.set(doc(db, 'audit_logs', auditId), auditPayload);
        }
      }
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, 'monthly_obligations');
      }
    }

    return pendingWrites.length;
  };

  // Contribution Mutations + Atomic Obligation Sync
  const generateSequentialReceiptNo = (baseReceipt: string, offset: number): string => {
    if (offset === 0) return baseReceipt;
    const match = baseReceipt.match(/^(.*?)(\d+)$/);
    if (match) {
      const prefix = match[1];
      const numStr = match[2];
      const nextVal = String(Number(numStr) + offset).padStart(numStr.length, '0');
      return `${prefix}${nextVal}`.slice(0, SCHEMA_LIMITS.CONTRIBUTION_RECEIPT);
    }
    return `${baseReceipt}-${offset + 1}`.slice(0, SCHEMA_LIMITS.CONTRIBUTION_RECEIPT);
  };

  const dispatchNewContributionToFirestore = async (
    data: OfflineQueuedContributionPayload
  ) => {
    if (!user || realIsReadOnly) return;
    const now = new Date().toISOString();
    const stamp = Date.now().toString(36);
    const actorName = (user.displayName || user.email || user.uid).slice(
      0,
      SCHEMA_LIMITS.MEMBER_FULL_NAME
    );
    const monthsToSave =
      data.ethiopianMonths && data.ethiopianMonths.length > 0
        ? data.ethiopianMonths
        : [data.ethiopianMonth];
    const effectiveStatus: ContributionStatus = realIsFinanceOfficer ? data.status : 'pending';
    const isVerifiedOnCreate = effectiveStatus === 'completed' || effectiveStatus === 'verified';

    const batch = writeBatch(db);
    const createdContributions: Contribution[] = [];

    monthsToSave.forEach((month, idx) => {
      const recNo = generateSequentialReceiptNo(data.receiptNumber, idx);
      const docId = sanitizeDocId(`${recNo}-${stamp}-${idx}`);
      const payload: Record<string, unknown> = {
        memberId: data.memberId.slice(0, SCHEMA_LIMITS.CONTRIBUTION_MEMBER_ID),
        memberName: data.memberName.slice(0, SCHEMA_LIMITS.CONTRIBUTION_MEMBER_NAME),
        receiptNumber: recNo,
        amountETB: data.amountETB,
        ethiopianMonth: month.slice(0, SCHEMA_LIMITS.CONTRIBUTION_MONTH),
        ethiopianYear: data.ethiopianYear,
        paymentMethod: data.paymentMethod,
        transactionReference: (data.transactionReference || '').slice(
          0,
          SCHEMA_LIMITS.CONTRIBUTION_TX_REF
        ),
        proofFileUrl: (data.proofFileUrl || '').slice(0, SCHEMA_LIMITS.CONTRIBUTION_PROOF_URL),
        proofFileName: (data.proofFileName || '').slice(0, SCHEMA_LIMITS.CONTRIBUTION_PROOF_NAME),
        notes: (data.notes || '').slice(0, SCHEMA_LIMITS.CONTRIBUTION_NOTES),
        paymentDate: (data.paymentDate || now.slice(0, 10)).slice(0, 64),
        isAdvancePayment: Boolean(data.isAdvancePayment || monthsToSave.length > 1),
        recordedBy: user.uid,
        status: effectiveStatus,
        createdAt: now,
        updatedAt: now,
      };
      if (data.pledgeId) {
        payload.pledgeId = data.pledgeId.slice(0, SCHEMA_LIMITS.DOC_ID);
      }
      if (data.obligationId && monthsToSave.length === 1) {
        payload.obligationId = data.obligationId.slice(0, SCHEMA_LIMITS.DOC_ID);
      } else {
        payload.obligationId = buildObligationDocId(data.memberId, data.ethiopianYear, month);
      }
      if (isVerifiedOnCreate) {
        payload.verifiedBy = user.uid;
        payload.verifiedByName = actorName;
        payload.verifiedAt = now;
      }
      if (realIsFinanceOfficer && data.verificationNotes?.trim()) {
        payload.verificationNotes = data.verificationNotes
          .trim()
          .slice(0, SCHEMA_LIMITS.CONTRIBUTION_VERIFICATION_NOTES);
      }

      batch.set(doc(db, 'contributions', docId), payload);
      createdContributions.push({
        ...(payload as unknown as Omit<Contribution, 'id'>),
        id: docId,
      });
    });

    const nextContributions = [...contributions, ...createdContributions];
    if (realIsFinanceOfficer) {
      monthsToSave.forEach((month) => {
        syncObligationInBatch(
          batch,
          data.memberId,
          month,
          data.ethiopianYear,
          nextContributions,
          now
        );
      });

      const notifId = sanitizeDocId(`notif-${stamp}-${Math.random().toString(36).slice(2, 6)}`);
      batch.set(doc(db, 'notifications', notifId), {
        recipientMemberId: data.memberId.slice(0, SCHEMA_LIMITS.MEMBER_CODE),
        recipientName: data.memberName.slice(0, SCHEMA_LIMITS.MEMBER_FULL_NAME),
        eventType: 'payment_recorded',
        channel: 'website',
        title: `Payment Recorded: ${data.receiptNumber}`.slice(
          0,
          SCHEMA_LIMITS.NOTIFICATION_TITLE
        ),
        message: `${data.memberName} paid ${data.amountETB * monthsToSave.length} ETB (${monthsToSave.join(', ')} ${data.ethiopianYear}).`.slice(
          0,
          SCHEMA_LIMITS.NOTIFICATION_MESSAGE
        ),
        deliveryStatus: 'recorded',
        read: false,
        ethiopianMonth: monthsToSave[0].slice(0, SCHEMA_LIMITS.CONTRIBUTION_MONTH),
        ethiopianYear: data.ethiopianYear,
        createdBy: user.uid,
        createdAt: now,
      });
    }

    const batchAuditPayload = buildAuditPayload({
      action: 'contribution_created',
      targetType: 'contribution',
      targetId: data.receiptNumber,
      targetLabel: data.memberName,
      details:
        monthsToSave.length === 1
          ? `${data.amountETB} ETB · ${monthsToSave[0]} ${data.ethiopianYear} · ${data.paymentMethod}`
          : `${monthsToSave.length} months (${monthsToSave.join(', ')}) · ${data.amountETB} ETB/mo · ${data.ethiopianYear}`,
    });
    if (batchAuditPayload) {
      const auditId = sanitizeDocId(`log-${stamp}-${Math.random().toString(36).slice(2, 7)}`);
      batch.set(doc(db, 'audit_logs', auditId), batchAuditPayload);
    }

    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'contributions');
    }
  };

  const offlineQueue = useOfflineSyncQueue({
    isOnline,
    canDispatch: Boolean(authReady && user && roleResolved && !realIsReadOnly),
    contributions,
    dispatchContribution: dispatchNewContributionToFirestore,
    onFlushed: ({ syncedCount, skippedDuplicateCount }) => {
      const parts: string[] = [];
      if (syncedCount > 0) parts.push(`${syncedCount} ${t.offlineQueue.flushedNotice}`);
      if (skippedDuplicateCount > 0) {
        parts.push(`${skippedDuplicateCount} ${t.offlineQueue.skippedDupNotice}`);
      }
      if (parts.length > 0) {
        setQueueBannerNotice(parts.join(' · '));
      }
    },
  });

  const handleSaveContribution = async (
    data: Omit<Contribution, 'id' | 'recordedBy' | 'createdAt' | 'updatedAt'> & {
      ethiopianMonths?: string[];
    }
  ) => {
    if (!user || realIsReadOnly) return;
    if (!isOnline && !editingContribution) {
      const queued = offlineQueue.enqueueContribution(data);
      if (!queued.ok) {
        throw new Error(
          queued.reason === 'duplicate_tx_ref'
            ? t.smsExtractor.duplicateQueue
            : `Receipt number "${data.receiptNumber}" is already queued offline.`
        );
      }
      setQueueBannerNotice(t.offlineQueue.queuedSuccess);
      return;
    }

    const now = new Date().toISOString();
    const stamp = Date.now().toString(36);
    const actorName = (user.displayName || user.email || user.uid).slice(
      0,
      SCHEMA_LIMITS.MEMBER_FULL_NAME
    );

    if (editingContribution) {
      const path = `contributions/${editingContribution.id}`;
      const nextStatus: ContributionStatus = isFinanceOfficer
        ? data.status
        : editingContribution.status;
      const isNowVerified = nextStatus === 'completed' || nextStatus === 'verified';
      const wasVerified =
        editingContribution.status === 'completed' || editingContribution.status === 'verified';

      const submittedReceipt = data.receiptNumber
        .trim()
        .slice(0, SCHEMA_LIMITS.CONTRIBUTION_RECEIPT);
      const isTransitioningToVerified = isFinanceOfficer && isNowVerified && !wasVerified;
      const shouldGenerateNewReceipt =
        isTransitioningToVerified &&
        (!submittedReceipt || submittedReceipt === editingContribution.receiptNumber.trim());

      const nextReceiptNo = isFinanceOfficer
        ? shouldGenerateNewReceipt
          ? generateNextReceiptNumber({
              ethiopianYear: data.ethiopianYear,
              existingContributions: contributions,
            })
          : submittedReceipt || editingContribution.receiptNumber
        : editingContribution.receiptNumber;

      const updateFields: Record<string, unknown> = {
        amountETB: data.amountETB,
        ethiopianMonth: data.ethiopianMonth.slice(0, SCHEMA_LIMITS.CONTRIBUTION_MONTH),
        ethiopianYear: data.ethiopianYear,
        paymentMethod: data.paymentMethod,
        transactionReference: (data.transactionReference || '').slice(
          0,
          SCHEMA_LIMITS.CONTRIBUTION_TX_REF
        ),
        proofFileUrl: (data.proofFileUrl || '').slice(0, SCHEMA_LIMITS.CONTRIBUTION_PROOF_URL),
        proofFileName: (data.proofFileName || '').slice(0, SCHEMA_LIMITS.CONTRIBUTION_PROOF_NAME),
        notes: (data.notes || '').slice(0, SCHEMA_LIMITS.CONTRIBUTION_NOTES),
        paymentDate: (data.paymentDate || editingContribution.paymentDate || now.slice(0, 10)).slice(
          0,
          64
        ),
        status: nextStatus,
        updatedAt: now,
      };
      if (isFinanceOfficer && nextReceiptNo !== editingContribution.receiptNumber) {
        updateFields.receiptNumber = nextReceiptNo;
      }
      if (isFinanceOfficer && typeof data.verificationNotes === 'string') {
        updateFields.verificationNotes = data.verificationNotes
          .trim()
          .slice(0, SCHEMA_LIMITS.CONTRIBUTION_VERIFICATION_NOTES);
      }

      if (isTransitioningToVerified) {
        updateFields.verifiedBy = user.uid;
        updateFields.verifiedByName = actorName;
        updateFields.verifiedAt = now;
      }

      const updatedContribution: Contribution = {
        ...editingContribution,
        receiptNumber: nextReceiptNo,
        amountETB: data.amountETB,
        ethiopianMonth: data.ethiopianMonth,
        ethiopianYear: data.ethiopianYear,
        paymentMethod: data.paymentMethod,
        transactionReference: data.transactionReference,
        proofFileUrl: data.proofFileUrl,
        proofFileName: data.proofFileName,
        notes: data.notes,
        ...(isFinanceOfficer && typeof data.verificationNotes === 'string'
          ? {
              verificationNotes: data.verificationNotes
                .trim()
                .slice(0, SCHEMA_LIMITS.CONTRIBUTION_VERIFICATION_NOTES),
            }
          : {}),
        paymentDate: data.paymentDate,
        status: nextStatus,
        ...(isTransitioningToVerified
          ? { verifiedBy: user.uid, verifiedByName: actorName, verifiedAt: now }
          : {}),
        updatedAt: now,
      };
      const nextContributions = contributions.map((c) =>
        c.id === editingContribution.id ? updatedContribution : c
      );

      const batch = writeBatch(db);
      batch.update(doc(db, 'contributions', editingContribution.id), updateFields);
      syncObligationInBatch(
        batch,
        editingContribution.memberId,
        data.ethiopianMonth,
        data.ethiopianYear,
        nextContributions,
        now
      );
      if (
        editingContribution.ethiopianMonth !== data.ethiopianMonth ||
        editingContribution.ethiopianYear !== data.ethiopianYear
      ) {
        syncObligationInBatch(
          batch,
          editingContribution.memberId,
          editingContribution.ethiopianMonth,
          editingContribution.ethiopianYear,
          nextContributions,
          now
        );
      }

      if (isTransitioningToVerified) {
        const notifId = sanitizeDocId(`notif-${stamp}-${Math.random().toString(36).slice(2, 6)}`);
        batch.set(doc(db, 'notifications', notifId), {
          recipientMemberId: editingContribution.memberId.slice(0, SCHEMA_LIMITS.MEMBER_CODE),
          recipientName: editingContribution.memberName.slice(0, SCHEMA_LIMITS.MEMBER_FULL_NAME),
          eventType: 'payment_verified',
          channel: 'website',
          title: `Payment Verified: ${nextReceiptNo}`.slice(0, SCHEMA_LIMITS.NOTIFICATION_TITLE),
          message: `${editingContribution.memberName} payment of ${data.amountETB} ETB for ${data.ethiopianMonth} ${data.ethiopianYear} has been verified.`.slice(
            0,
            SCHEMA_LIMITS.NOTIFICATION_MESSAGE
          ),
          deliveryStatus: 'recorded',
          read: false,
          ethiopianMonth: data.ethiopianMonth.slice(0, SCHEMA_LIMITS.CONTRIBUTION_MONTH),
          ethiopianYear: data.ethiopianYear,
          createdBy: user.uid,
          createdAt: now,
        });
      }

      const auditPayload = buildAuditPayload({
        action: isTransitioningToVerified ? 'contribution_verified' : 'contribution_updated',
        targetType: 'contribution',
        targetId: nextReceiptNo,
        targetLabel: editingContribution.memberName,
        details: isTransitioningToVerified
          ? `Receipt ${editingContribution.receiptNumber} -> ${nextReceiptNo} · ${data.amountETB} ETB · ${data.ethiopianMonth} ${data.ethiopianYear}`
          : `${data.amountETB} ETB · ${data.ethiopianMonth} ${data.ethiopianYear} · ${nextStatus}`,
      });
      if (auditPayload) {
        const auditId = sanitizeDocId(`log-${stamp}-${Math.random().toString(36).slice(2, 7)}`);
        batch.set(doc(db, 'audit_logs', auditId), auditPayload);
      }

      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
      return;
    }

    await dispatchNewContributionToFirestore(data);
  };

  const handleQuickVerifyContribution = async (c: Contribution) => {
    if (!user || !isFinanceOfficer || c.status !== 'pending') return;
    const now = new Date().toISOString();
    const stamp = Date.now().toString(36);
    const actorName = (user.displayName || user.email || user.uid).slice(
      0,
      SCHEMA_LIMITS.MEMBER_FULL_NAME
    );

    const newReceiptNo = generateNextReceiptNumber({
      ethiopianYear: c.ethiopianYear,
      existingContributions: contributions,
    });

    const updated: Contribution = {
      ...c,
      receiptNumber: newReceiptNo,
      status: 'completed',
      verifiedBy: user.uid,
      verifiedByName: actorName,
      verifiedAt: now,
      updatedAt: now,
    };
    const nextContributions = contributions.map((item) => (item.id === c.id ? updated : item));

    const batch = writeBatch(db);
    batch.update(doc(db, 'contributions', c.id), {
      receiptNumber: newReceiptNo,
      status: 'completed',
      verifiedBy: user.uid,
      verifiedByName: actorName,
      verifiedAt: now,
      updatedAt: now,
    });

    syncObligationInBatch(
      batch,
      c.memberId,
      c.ethiopianMonth,
      c.ethiopianYear,
      nextContributions,
      now
    );

    const notifId = sanitizeDocId(`notif-${stamp}-${Math.random().toString(36).slice(2, 6)}`);
    batch.set(doc(db, 'notifications', notifId), {
      recipientMemberId: c.memberId.slice(0, SCHEMA_LIMITS.MEMBER_CODE),
      recipientName: c.memberName.slice(0, SCHEMA_LIMITS.MEMBER_FULL_NAME),
      eventType: 'payment_verified',
      channel: 'website',
      title: `Payment Verified: ${newReceiptNo}`.slice(0, SCHEMA_LIMITS.NOTIFICATION_TITLE),
      message: `${c.memberName} payment of ${c.amountETB} ETB for ${c.ethiopianMonth} ${c.ethiopianYear} has been verified.`.slice(
        0,
        SCHEMA_LIMITS.NOTIFICATION_MESSAGE
      ),
      deliveryStatus: 'recorded',
      read: false,
      ethiopianMonth: c.ethiopianMonth.slice(0, SCHEMA_LIMITS.CONTRIBUTION_MONTH),
      ethiopianYear: c.ethiopianYear,
      createdBy: user.uid,
      createdAt: now,
    });

    const auditPayload = buildAuditPayload({
      action: 'contribution_verified',
      targetType: 'contribution',
      targetId: newReceiptNo,
      targetLabel: c.memberName,
      details: `Receipt ${c.receiptNumber} -> ${newReceiptNo} · ${c.amountETB} ETB · ${c.ethiopianMonth} ${c.ethiopianYear}`,
    });
    if (auditPayload) {
      const auditId = sanitizeDocId(`log-${stamp}-${Math.random().toString(36).slice(2, 7)}`);
      batch.set(doc(db, 'audit_logs', auditId), auditPayload);
    }

    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `contributions/${c.id}`);
    }
  };

  const handleVerifyAllPendingContributions = async (): Promise<number> => {
    if (!user || !isFinanceOfficer) return 0;
    const pendingItems = contributions.filter((c) => c.status === 'pending');
    if (pendingItems.length === 0) return 0;

    const now = new Date().toISOString();
    const stamp = Date.now().toString(36);
    const actorName = (user.displayName || user.email || user.uid).slice(
      0,
      SCHEMA_LIMITS.MEMBER_FULL_NAME
    );

    const reservedReceipts = new Set<string>();
    const receiptByContribId = new Map<string, string>();
    const affectedPeriods = new Map<
      string,
      { memberId: string; ethiopianMonth: string; ethiopianYear: number }
    >();

    const ops: BatchOp[] = [];
    const sortedPending = [...pendingItems].sort((a, b) =>
      (a.createdAt || '').localeCompare(b.createdAt || '')
    );

    for (const c of sortedPending) {
      const newReceiptNo = generateNextReceiptNumber({
        ethiopianYear: c.ethiopianYear,
        existingContributions: contributions,
        reservedReceipts,
      });
      receiptByContribId.set(c.id, newReceiptNo);

      ops.push({
        type: 'update',
        ref: doc(db, 'contributions', c.id),
        data: {
          receiptNumber: newReceiptNo,
          status: 'completed',
          verifiedBy: user.uid,
          verifiedByName: actorName,
          verifiedAt: now,
          updatedAt: now,
        },
      });

      const periodKey = `${c.memberId}::${c.ethiopianYear}::${c.ethiopianMonth}`;
      affectedPeriods.set(periodKey, {
        memberId: c.memberId,
        ethiopianMonth: c.ethiopianMonth,
        ethiopianYear: c.ethiopianYear,
      });

      const notifId = sanitizeDocId(
        `notif-${stamp}-${c.id.slice(0, 10)}-${Math.random().toString(36).slice(2, 5)}`
      );
      ops.push({
        type: 'set',
        ref: doc(db, 'notifications', notifId),
        data: {
          recipientMemberId: c.memberId.slice(0, SCHEMA_LIMITS.MEMBER_CODE),
          recipientName: c.memberName.slice(0, SCHEMA_LIMITS.MEMBER_FULL_NAME),
          eventType: 'payment_verified',
          channel: 'website',
          title: `Payment Verified: ${newReceiptNo}`.slice(0, SCHEMA_LIMITS.NOTIFICATION_TITLE),
          message: `${c.memberName} payment of ${c.amountETB} ETB for ${c.ethiopianMonth} ${c.ethiopianYear} has been verified.`.slice(
            0,
            SCHEMA_LIMITS.NOTIFICATION_MESSAGE
          ),
          deliveryStatus: 'recorded',
          read: false,
          ethiopianMonth: c.ethiopianMonth.slice(0, SCHEMA_LIMITS.CONTRIBUTION_MONTH),
          ethiopianYear: c.ethiopianYear,
          createdBy: user.uid,
          createdAt: now,
        },
      });
    }

    const nextContributions = contributions.map((item) => {
      const nextRec = receiptByContribId.get(item.id);
      if (!nextRec) return item;
      return {
        ...item,
        receiptNumber: nextRec,
        status: 'completed' as ContributionStatus,
        verifiedBy: user.uid,
        verifiedByName: actorName,
        verifiedAt: now,
        updatedAt: now,
      };
    });

    for (const period of affectedPeriods.values()) {
      const targetMember = members.find((m) => m.memberId === period.memberId);
      if (!targetMember) continue;
      const targetPledge =
        pledges.find((p) => p.memberId === period.memberId && p.status === 'active') ||
        pledges.find((p) => p.memberId === period.memberId) ||
        null;
      const existingOb =
        obligations.find(
          (ob) =>
            ob.memberId === period.memberId &&
            ob.ethiopianYear === period.ethiopianYear &&
            ob.ethiopianMonth === period.ethiopianMonth
        ) || null;

      const computed = computeMemberPeriodObligation({
        member: targetMember,
        pledge: targetPledge,
        pledgeHistory,
        existingObligation: existingOb,
        contributions: nextContributions,
        ethiopianYear: period.ethiopianYear,
        ethiopianMonth: period.ethiopianMonth,
      });

      if (
        !existingOb &&
        computed.expectedAmountETB === 0 &&
        computed.paidAmountETB === 0 &&
        computed.pendingAmountETB === 0
      ) {
        continue;
      }

      const obDocId =
        existingOb?.id ||
        buildObligationDocId(period.memberId, period.ethiopianYear, period.ethiopianMonth);

      const obPayload = {
        memberId: targetMember.memberId.slice(0, SCHEMA_LIMITS.MEMBER_CODE),
        memberName: targetMember.fullName.slice(0, SCHEMA_LIMITS.MEMBER_FULL_NAME),
        ...(targetPledge?.id ? { pledgeId: targetPledge.id.slice(0, SCHEMA_LIMITS.DOC_ID) } : {}),
        ...(targetPledge?.pledgeReference
          ? { pledgeReference: targetPledge.pledgeReference.slice(0, SCHEMA_LIMITS.PLEDGE_REF) }
          : {}),
        ethiopianMonth: period.ethiopianMonth.slice(0, SCHEMA_LIMITS.CONTRIBUTION_MONTH),
        ethiopianYear: period.ethiopianYear,
        expectedAmountETB: computed.expectedAmountETB,
        paidAmountETB: computed.paidAmountETB,
        pendingAmountETB: computed.pendingAmountETB,
        remainingAmountETB: computed.remainingAmountETB,
        status: computed.status,
        createdBy: existingOb?.createdBy || user.uid,
        createdAt: existingOb?.createdAt || now,
        updatedAt: now,
      };

      ops.push({
        type: existingOb ? 'update' : 'set',
        ref: doc(db, 'monthly_obligations', obDocId),
        data: obPayload,
      });
    }

    const receiptPreview = Array.from(receiptByContribId.values()).slice(0, 4).join(', ');
    const auditPayload = buildAuditPayload({
      action: 'contribution_verified',
      targetType: 'contribution',
      targetId: 'batch-verify-pending',
      targetLabel: `Verified ${pendingItems.length} pending payment(s)`,
      details: `Generated new receipts: ${receiptPreview}${
        pendingItems.length > 4 ? ` (+${pendingItems.length - 4} more)` : ''
      }`,
    });
    if (auditPayload) {
      const auditId = sanitizeDocId(`log-${stamp}-${Math.random().toString(36).slice(2, 7)}`);
      ops.push({
        type: 'set',
        ref: doc(db, 'audit_logs', auditId),
        data: auditPayload,
      });
    }

    await commitOpsInChunks(ops, OperationType.UPDATE, 'contributions');
    return pendingItems.length;
  };

  const handleVoidContribution = async (c: Contribution, reason: string) => {
    if (!user || !isFinanceOfficer) return;
    const now = new Date().toISOString();
    const stamp = Date.now().toString(36);

    const updated: Contribution = {
      ...c,
      status: 'voided',
      reversalReason: reason.slice(0, SCHEMA_LIMITS.PLEDGE_REASON),
      reversedBy: user.uid,
      reversedAt: now,
      updatedAt: now,
    };
    const nextContributions = contributions.map((item) => (item.id === c.id ? updated : item));

    const batch = writeBatch(db);
    batch.update(doc(db, 'contributions', c.id), {
      status: 'voided',
      reversalReason: reason.slice(0, SCHEMA_LIMITS.PLEDGE_REASON),
      reversedBy: user.uid,
      reversedAt: now,
      updatedAt: now,
    });

    syncObligationInBatch(
      batch,
      c.memberId,
      c.ethiopianMonth,
      c.ethiopianYear,
      nextContributions,
      now
    );

    const auditPayload = buildAuditPayload({
      action: 'payment_reversed',
      targetType: 'contribution',
      targetId: c.receiptNumber,
      targetLabel: c.memberName,
      details: `Voided ${c.amountETB} ETB (${c.ethiopianMonth} ${c.ethiopianYear}): ${reason}`,
    });
    if (auditPayload) {
      const auditId = sanitizeDocId(`log-${stamp}-${Math.random().toString(36).slice(2, 7)}`);
      batch.set(doc(db, 'audit_logs', auditId), auditPayload);
    }

    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `contributions/${c.id}`);
    }
  };

  const handleDeleteContribution = async (c: Contribution) => {
    if (!user || !canDelete) return;
    const now = new Date().toISOString();
    const stamp = Date.now().toString(36);
    const nextContributions = contributions.filter((item) => item.id !== c.id);

    const batch = writeBatch(db);
    batch.delete(doc(db, 'contributions', c.id));
    syncObligationInBatch(
      batch,
      c.memberId,
      c.ethiopianMonth,
      c.ethiopianYear,
      nextContributions,
      now
    );

    const auditPayload = buildAuditPayload({
      action: 'contribution_deleted',
      targetType: 'contribution',
      targetId: c.receiptNumber,
      targetLabel: c.memberName,
      details: `${c.amountETB} ETB · ${c.ethiopianMonth} ${c.ethiopianYear}`,
    });
    if (auditPayload) {
      const auditId = sanitizeDocId(`log-${stamp}-${Math.random().toString(36).slice(2, 7)}`);
      batch.set(doc(db, 'audit_logs', auditId), auditPayload);
    }

    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `contributions/${c.id}`);
    }
  };

  // Notifications Mutations
  const handleCreateNotifications = async (
    items: Omit<AppNotification, 'id' | 'createdBy' | 'createdAt'>[]
  ): Promise<number> => {
    if (!user || !isFinanceOfficer || items.length === 0) return 0;
    const now = new Date().toISOString();
    const stamp = Date.now().toString(36);

    const CHUNK = 400;
    for (let i = 0; i < items.length; i += CHUNK) {
      const slice = items.slice(i, i + CHUNK);
      const batch = writeBatch(db);
      slice.forEach((n, idx) => {
        const docId = sanitizeDocId(`notif-${stamp}-${i + idx}-${Math.random().toString(36).slice(2, 5)}`);
        const payload: Record<string, unknown> = {
          eventType: n.eventType,
          channel: n.channel,
          title: n.title.slice(0, SCHEMA_LIMITS.NOTIFICATION_TITLE),
          message: n.message.slice(0, SCHEMA_LIMITS.NOTIFICATION_MESSAGE),
          deliveryStatus: n.deliveryStatus,
          read: Boolean(n.read),
          createdBy: user.uid,
          createdAt: now,
        };
        if (n.recipientMemberId) {
          payload.recipientMemberId = n.recipientMemberId.slice(0, SCHEMA_LIMITS.MEMBER_CODE);
        }
        if (n.recipientName) {
          payload.recipientName = n.recipientName.slice(0, SCHEMA_LIMITS.MEMBER_FULL_NAME);
        }
        if (n.dedupeKey) {
          payload.dedupeKey = n.dedupeKey.slice(0, SCHEMA_LIMITS.NOTIFICATION_DEDUPE);
        }
        if (n.ethiopianMonth) {
          payload.ethiopianMonth = n.ethiopianMonth.slice(0, SCHEMA_LIMITS.CONTRIBUTION_MONTH);
        }
        if (n.ethiopianYear !== undefined) {
          payload.ethiopianYear = n.ethiopianYear;
        }
        batch.set(doc(db, 'notifications', docId), payload);
      });

      if (i === 0) {
        const auditPayload = buildAuditPayload({
          action: 'notification_sent',
          targetType: 'notification',
          targetId: `batch-${stamp}`,
          targetLabel: `${items.length} reminders`,
          details: `Channels: ${Array.from(new Set(items.map((x) => x.channel))).join(', ')}`,
        });
        if (auditPayload) {
          const auditId = sanitizeDocId(`log-${stamp}-${Math.random().toString(36).slice(2, 7)}`);
          batch.set(doc(db, 'audit_logs', auditId), auditPayload);
        }
      }

      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, 'notifications');
      }
    }

    return items.length;
  };

  const handleMarkNotificationRead = async (n: AppNotification) => {
    if (!user || !isFinanceOfficer) return;
    const path = `notifications/${n.id}`;
    try {
      await updateDoc(doc(db, 'notifications', n.id), {
        read: !n.read,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  };

  const handleMarkAllNotificationsRead = async (items: AppNotification[]): Promise<number> => {
    if (!user || !isFinanceOfficer) return 0;
    const unread = items.filter((n) => !n.read);
    if (unread.length === 0) return 0;

    const chunkSize = 400;
    for (let i = 0; i < unread.length; i += chunkSize) {
      const chunk = unread.slice(i, i + chunkSize);
      const batch = writeBatch(db);
      chunk.forEach((n) => {
        batch.update(doc(db, 'notifications', n.id), { read: true });
      });
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, 'notifications');
      }
    }
    return unread.length;
  };

  const handleMarkNotificationsSent = async (items: AppNotification[]): Promise<number> => {
    if (!user || !isFinanceOfficer || items.length === 0) return 0;
    const targets = items.filter((n) => n.deliveryStatus !== 'sent' || !n.read);
    if (targets.length === 0) return 0;

    const chunkSize = 400;
    for (let i = 0; i < targets.length; i += chunkSize) {
      const chunk = targets.slice(i, i + chunkSize);
      const batch = writeBatch(db);
      chunk.forEach((n) => {
        batch.update(doc(db, 'notifications', n.id), {
          deliveryStatus: 'sent',
          read: true,
        });
      });
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, 'notifications');
      }
    }
    return targets.length;
  };

  const handleDeleteNotifications = async (
    items: AppNotification[],
    clearAll = false
  ): Promise<number> => {
    if (!user || !isAdmin) return 0;

    if (clearAll) {
      let totalDeleted = 0;
      while (true) {
        const snap = await getDocs(query(collection(db, 'notifications'), limit(400)));
        if (snap.empty) break;
        const batch = writeBatch(db);
        snap.docs.forEach((d) => batch.delete(d.ref));
        try {
          await batch.commit();
          totalDeleted += snap.size;
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, 'notifications');
          break;
        }
        if (snap.size < 400) break;
      }
      return totalDeleted;
    }

    if (items.length === 0) return 0;
    const chunkSize = 400;
    for (let i = 0; i < items.length; i += chunkSize) {
      const chunk = items.slice(i, i + chunkSize);
      const batch = writeBatch(db);
      chunk.forEach((n) => {
        batch.delete(doc(db, 'notifications', n.id));
      });
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, 'notifications');
      }
    }
    return items.length;
  };

  // Settings & Role Management
  const handleSaveSettings = async (data: CenterSetting) => {
    if (!user || !isAdmin) return;
    const path = 'settings/center';
    const remDay = Math.min(28, Math.max(1, Number(data.reminderDayOfMonth ?? 20)));
    const fy = Math.min(2200, Math.max(2000, Number(data.financialYear ?? getCurrentEthiopianDate().year)));

    try {
      await setDoc(doc(db, 'settings', 'center'), {
        centerName: data.centerName.slice(0, SCHEMA_LIMITS.SETTING_CENTER_NAME),
        phone: (data.phone || '').slice(0, SCHEMA_LIMITS.SETTING_PHONE),
        email: (data.email || '').slice(0, SCHEMA_LIMITS.SETTING_EMAIL),
        bankAccountDetails: (data.bankAccountDetails || '').slice(
          0,
          SCHEMA_LIMITS.SETTING_BANK_DETAILS
        ),
        bankInfoImage: (data.bankInfoImage || '').slice(0, SCHEMA_LIMITS.SETTING_BANK_IMAGE),
        monthlyTargetETB: Math.min(
          SCHEMA_LIMITS.MAX_TARGET_ETB,
          Math.max(0, Number(data.monthlyTargetETB ?? 0))
        ),
        defaultCurrency: 'ETB',
        financialYear: fy,
        calendarSystem: data.calendarSystem || 'ethiopian',
        memberIdFormat: (data.memberIdFormat || 'ALF-M-###').slice(0, SCHEMA_LIMITS.SETTING_FORMAT),
        pledgeRefFormat: (data.pledgeRefFormat || 'ALF-PLG-####').slice(
          0,
          SCHEMA_LIMITS.SETTING_FORMAT
        ),
        receiptFormat: (data.receiptFormat || 'ALF-REC-{YYYY}-####').slice(
          0,
          SCHEMA_LIMITS.SETTING_FORMAT
        ),
        reminderDayOfMonth: remDay,
        enabledChannels: (data.enabledChannels || ['website', 'whatsapp', 'telegram', 'email']).slice(
          0,
          5
        ),
        allowAdvancePayments: data.allowAdvancePayments !== false,
        requirePaymentVerification: Boolean(data.requirePaymentVerification),
        allowMemberSelfRegistration: Boolean(data.allowMemberSelfRegistration),
        updatedBy: user.uid,
        updatedAt: new Date().toISOString(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
    await recordAuditLog({
      action: 'settings_updated',
      targetType: 'settings',
      targetId: 'center',
      targetLabel: data.centerName,
      details: `Target: ${data.monthlyTargetETB ?? 0} ETB${data.bankInfoImage ? ' · Bank image attached' : ''}`,
    });
  };

  const handleGrantAdmin = async (
    email: string,
    role: AdminRoleType,
    companionUid?: string
  ) => {
    if (!user || !isOwner) return;
    const cleanEmail = email.trim().toLowerCase().slice(0, SCHEMA_LIMITS.ADMIN_EMAIL);
    const path = `admins/${cleanEmail}`;
    const payload = {
      email: cleanEmail,
      role,
      grantedBy: (user.email || user.uid).slice(0, SCHEMA_LIMITS.ADMIN_EMAIL),
      grantedAt: new Date().toISOString(),
    };
    try {
      await setDoc(doc(db, 'admins', cleanEmail), payload);
      if (companionUid && companionUid.trim() && companionUid.trim() !== cleanEmail) {
        const cleanUid = companionUid.trim().slice(0, 128);
        await setDoc(doc(db, 'admins', cleanUid), payload);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
    await recordAuditLog({
      action: 'admin_granted',
      targetType: 'admin',
      targetId: cleanEmail,
      targetLabel: cleanEmail,
      details: `Role granted: ${role.toUpperCase()}${companionUid ? ' · Login account provisioned' : ''}`,
    });
  };

  const handleRevokeAdmin = async (adminId: string) => {
    if (!isOwner) return;
    const targetAdmin = admins.find((a) => a.id === adminId);
    const targetEmail = (targetAdmin?.email || '').trim().toLowerCase();
    const matchingIds = new Set<string>([adminId]);
    if (targetEmail) {
      admins.forEach((row) => {
        if ((row.email || '').trim().toLowerCase() === targetEmail) {
          matchingIds.add(row.id);
        }
      });
    }
    const path = `admins/${adminId}`;
    try {
      await Promise.all(
        Array.from(matchingIds).map((id) => deleteDoc(doc(db, 'admins', id)))
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
    await recordAuditLog({
      action: 'admin_revoked',
      targetType: 'admin',
      targetId: adminId,
      targetLabel: targetAdmin?.email || adminId,
      details: `Revoked ${targetAdmin ? targetAdmin.role.toUpperCase() : 'admin'} role`,
    });
  };

  if (verifyToken) {
    const clearPortalUrlParams = (url: URL) => {
      [
        'verify',
        'portal',
        'pay',
        'channel',
        'orderId',
        'memberId',
        'name',
        'amount',
        'month',
        'year',
      ].forEach((key) => url.searchParams.delete(key));
    };

    return (
      <PublicVerificationView
        token={verifyToken}
        initialTab={verifyToken === 'pay' ? 'pay' : undefined}
        payLinkParams={payLinkParams}
        lang={lang}
        currency={currencyMode}
        theme={themeMode}
        onChangeTheme={setThemeMode}
        centerSettings={centerSettings}
        existingContributions={contributions}
        members={members}
        canSubmitDirectToLedger={Boolean(user && !realIsReadOnly)}
        onSubmitCbePayment={
          user && !realIsReadOnly
            ? async (payload) => {
                const matchedMember = members.find(
                  (m) =>
                    m.memberId.toLowerCase() === (payload.memberId || '').toLowerCase() ||
                    m.memberId.toLowerCase() === payload.orderId.toLowerCase()
                );
                const isTelebirr = payload.channel === 'telebirr';
                await handleSaveContribution({
                  memberId: (matchedMember?.memberId || payload.memberId || payload.orderId || 'CBE-PAY').slice(
                    0,
                    SCHEMA_LIMITS.CONTRIBUTION_MEMBER_ID
                  ),
                  memberName: (matchedMember?.fullName || payload.payerName).slice(
                    0,
                    SCHEMA_LIMITS.CONTRIBUTION_MEMBER_NAME
                  ),
                  receiptNumber: suggestedReceiptNo,
                  amountETB: payload.amountETB,
                  ethiopianMonth: payload.ethiopianMonth,
                  ethiopianYear: payload.ethiopianYear,
                  paymentMethod: isTelebirr ? 'telebirr' : 'bank_transfer',
                  paymentDate: new Date().toISOString().slice(0, 10),
                  transactionReference: payload.ftReference,
                  notes: `${isTelebirr ? 'Telebirr *127#' : 'CBE *889# Deposit'} | Order: ${payload.orderId || '—'} | Phone: ${payload.phoneNumber || '—'}`.slice(
                    0,
                    SCHEMA_LIMITS.CONTRIBUTION_NOTES
                  ),
                  status: 'pending',
                });
              }
            : undefined
        }
        onToggleLang={() => setLang((prev) => (prev === 'om' ? 'en' : 'om'))}
        onToggleCurrency={() =>
          setCurrencyMode((prev) => (prev === 'ETB' ? 'USD' : 'ETB'))
        }
        onOpenSelfRegister={() => {
          const url = new URL(window.location.href);
          clearPortalUrlParams(url);
          window.history.replaceState({}, '', url.pathname + url.search + url.hash);
          setPayLinkParams(null);
          setVerifyToken(null);
          if (user) {
            setActiveTab('members');
            setEditingMember(null);
            setMemberModalOpen(true);
          } else {
            setPendingPostSignupMemberReg(true);
          }
        }}
        onSelectToken={(nextToken) => {
          const url = new URL(window.location.href);
          url.searchParams.set('verify', nextToken);
          window.history.replaceState({}, '', url.pathname + url.search + url.hash);
          setVerifyToken(nextToken);
        }}
        onReturnToPortal={() => {
          const url = new URL(window.location.href);
          clearPortalUrlParams(url);
          window.history.replaceState({}, '', url.pathname + url.search + url.hash);
          setPayLinkParams(null);
          setVerifyToken(null);
        }}
      />
    );
  }

  if (registerToken && !editingMember && (!user || !memberModalOpen) && !guestAuthStepOpen) {
    const usePublicIntake = !user || isReadOnly;
    return (
      <MemberModal
        isOpen={true}
        onClose={() => {
          setMemberModalOpen(false);
          clearRegisterQueryParam();
        }}
        onSave={async (data, options) => {
          if (usePublicIntake) {
            return await handleSubmitPublicRegistration(data, registerToken);
          }
          await handleSaveMember(data, options);
        }}
        editingMember={null}
        existingMembers={usePublicIntake ? [] : members}
        suggestedCode={suggestedMemberCode}
        canEditMemberId={Boolean(user && canManageFinance)}
        defaultFullName={user ? userDisplayNameOverride || user.displayName || '' : ''}
        defaultAccountType={userAccountType}
        defaultOrganizationName={userOrganizationName}
        defaultAccountEmail={user ? userProfileEmail || user.email || '' : ''}
        defaultTelegramUsername={userTelegramOverride}
        defaultWhatsappPhone={userWhatsappOverride}
        initialDefaults={
          parsedRegistrationInvite
            ? {
                monthlyPledgeETB: parsedRegistrationInvite.defaultPledgeETB,
                category: parsedRegistrationInvite.defaultCategory,
              }
            : null
        }
        isFullPageRegistration={true}
        isGuestMode={!user}
        isPublicIntakeMode={usePublicIntake}
        isReadOnlyUser={isReadOnly}
        operatorUid={user?.uid || null}
        onRememberOperatorSocial={({ telegramUsername, whatsappPhone }) => {
          if (telegramUsername) setUserTelegramOverride(telegramUsername);
          if (whatsappPhone) setUserWhatsappOverride(whatsappPhone);
          if (user?.uid) {
            saveOperatorSocialContact(user.uid, {
              telegram: telegramUsername,
              whatsapp: whatsappPhone,
            });
            const updates: Record<string, string> = { updatedAt: new Date().toISOString() };
            if (telegramUsername) updates.telegramUsername = telegramUsername;
            if (whatsappPhone) updates.whatsappPhone = whatsappPhone;
            void updateDoc(doc(db, 'users', user.uid), updates).catch(() => undefined);
          }
        }}
        lang={lang}
      />
    );
  }

  if (!authReady || (Boolean(user) && Boolean(pendingGuestMemberDraft) && (!roleResolved || dataLoading))) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 alf-canvas px-4 text-center">
        <div className="w-8 h-8 rounded-full border-2 alf-spinner-brand animate-spin" />
        {(Boolean(registerToken) || pendingPostSignupMemberReg || Boolean(pendingGuestMemberDraft)) && (
          <p className="text-sm font-semibold alf-text-primary">
            {lang === 'om'
              ? pendingGuestMemberDraft
                ? 'Galmee miseensa keessan kuusaa jira...'
                : 'Fuula galmee miseensa haaraa banaa jira...'
              : pendingGuestMemberDraft
              ? 'Saving your member registration...'
              : 'Opening New Member Registration form...'}
          </p>
        )}
      </div>
    );
  }

  if (!user) {
    return (
      <AuthGate
        lang={lang}
        theme={themeMode}
        onChangeTheme={setThemeMode}
        onToggleLang={() => setLang((prev) => (prev === 'om' ? 'en' : 'om'))}
        onOpenPublicPortal={() => setVerifyToken('portal')}
        onOpenPayPortal={() => setVerifyToken('pay')}
        onProfileSynced={(profile) => {
          setUserDisplayNameOverride(profile.displayName);
          if (profile.accountType) setUserAccountType(profile.accountType);
          if (profile.organizationName) setUserOrganizationName(profile.organizationName);
          if (profile.email) setUserProfileEmail(profile.email);
          if (profile.telegramUsername) setUserTelegramOverride(profile.telegramUsername);
          if (profile.whatsappPhone) setUserWhatsappOverride(profile.whatsappPhone);
          if (profile.preferredSignInRole) setPreferredSignInRole(profile.preferredSignInRole);
          if (profile.goToMemberRegistration && !pendingGuestMemberDraft) {
            setPendingPostSignupMemberReg(true);
          }
        }}
        registrationInvite={parsedRegistrationInvite}
        isRegistrationFlow={Boolean(registerToken) || pendingPostSignupMemberReg || Boolean(pendingGuestMemberDraft)}
        hasSavedRegistrationDraft={Boolean(pendingGuestMemberDraft)}
        onBackToRegistrationForm={
          pendingGuestMemberDraft ? () => setGuestAuthStepOpen(false) : undefined
        }
      />
    );
  }

  const allTabLabels: Record<ActiveTab, string> = {
    dashboard: t.nav.dashboard,
    members: t.nav.members,
    pledges: t.nav.pledges,
    timeline: t.nav.timeline,
    collections: t.nav.collections,
    contributions: t.nav.contributions,
    reports: t.nav.reports,
    memberCards: t.nav.memberCards,
    notifications: t.nav.notifications,
    settings: t.nav.settings,
    help: t.nav.help,
  };

  interface SidebarNavItem {
    key: string;
    tabId: ActiveTab;
    label: string;
    icon: React.ReactNode;
    badge?: number;
    badgeTone?: 'rose' | 'amber' | 'sky';
    onBeforeNavigate?: () => void;
  }

  // Primary direct sidebar links (badges strictly on active queues only)
  const mainSidebarItems: SidebarNavItem[] = [
    {
      key: 'dashboard',
      tabId: 'dashboard',
      label: t.nav.dashboard,
      icon: <LayoutDashboard className="w-4 h-4" />,
    },
    {
      key: 'members',
      tabId: 'members',
      label: t.nav.members,
      icon: <Users className="w-4 h-4" />,
      badge: pendingPublicRegistrationsCount > 0 ? pendingPublicRegistrationsCount : undefined,
      badgeTone: 'sky',
    },
    {
      key: 'pledges',
      tabId: 'pledges',
      label: t.nav.pledges,
      icon: <Award className="w-4 h-4" />,
    },
    {
      key: 'contributions',
      tabId: 'contributions',
      label: t.nav.contributions,
      icon: <CreditCard className="w-4 h-4" />,
      badge: pendingContributionsCount > 0 ? pendingContributionsCount : undefined,
      badgeTone: 'amber',
      onBeforeNavigate: () => {
        setContributionsStatusHint(pendingContributionsCount > 0 ? 'pending' : 'all');
      },
    },
    {
      key: 'collections',
      tabId: 'collections',
      label: t.nav.collections,
      icon: <AlertTriangle className="w-4 h-4" />,
      badge: overdueFollowUpCount > 0 ? overdueFollowUpCount : undefined,
      badgeTone: 'rose',
    },
    {
      key: 'reports',
      tabId: 'reports',
      label: t.nav.reports,
      icon: <BarChart3 className="w-4 h-4" />,
    },
    {
      key: 'notifications',
      tabId: 'notifications',
      label: t.nav.notifications,
      icon: <Bell className="w-4 h-4" />,
      badge: unreadNotificationCount > 0 ? unreadNotificationCount : undefined,
      badgeTone: 'rose',
    },
  ];

  // Bottom utility sidebar links
  const bottomSidebarItems: SidebarNavItem[] = [
    {
      key: 'memberCards',
      tabId: 'memberCards',
      label: lang === 'om' ? 'Liinkiilee Fi Kaardii' : 'Links & ID Cards',
      icon: <Link2 className="w-4 h-4" />,
    },
    {
      key: 'settings',
      tabId: 'settings',
      label: t.nav.settings,
      icon: <Settings className="w-4 h-4" />,
    },
    {
      key: 'help',
      tabId: 'help',
      label: t.nav.help,
      icon: <HelpCircle className="w-4 h-4" />,
    },
  ];

  const isSidebarItemActive = (tabId: ActiveTab) => {
    if (activeTab === tabId) return true;
    if (tabId === 'pledges' && activeTab === 'timeline') return true;
    return false;
  };

  const roleLabel =
    effectiveViewRole === 'owner'
      ? t.roles.owner
      : effectiveViewRole === 'admin'
      ? t.roles.admin
      : effectiveViewRole === 'finance_officer'
      ? t.roles.finance_officer
      : effectiveViewRole === 'auditor'
      ? t.roles.auditor
      : t.roles.recorder;

  const resolvedUserDisplayName =
    user.displayName || userDisplayNameOverride || formatAccountIdentifier(user.email) || user.uid;
  const headerRoleText =
    effectiveViewRole === 'owner'
      ? 'Owner'
      : effectiveViewRole === 'admin'
      ? 'Admin'
      : effectiveViewRole === 'finance_officer'
      ? 'Finance'
      : effectiveViewRole === 'auditor'
      ? 'Auditor'
      : t.roles.recorder;

  const renderSidebarItem = (entry: SidebarNavItem, isCompactRail: boolean) => {
    const isActive = isSidebarItemActive(entry.tabId);
    const badgeColor =
      entry.badgeTone === 'amber'
        ? 'bg-amber-500 text-slate-950'
        : entry.badgeTone === 'sky'
        ? 'bg-sky-500 text-white'
        : 'bg-rose-500 text-white';

    return (
      <button
        key={entry.key}
        type="button"
        title={isCompactRail ? entry.label : undefined}
        onClick={() => {
          entry.onBeforeNavigate?.();
          setActiveTab(entry.tabId);
          setMobileNavOpen(false);
          setRailFlyoutGroup(null);
        }}
        className={`group relative w-full flex items-center rounded-xl text-xs transition-colors cursor-pointer ${
          isCompactRail ? 'justify-center p-2' : 'justify-between gap-2 px-2.5 py-2'
        } ${
          isActive
            ? 'alf-sidebar-active font-semibold shadow-xs'
            : 'font-medium text-slate-200 hover:bg-white/10 hover:text-white'
        }`}
      >
        <span className="flex items-center gap-2.5 min-w-0">
          <span
            className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 border transition-colors ${
              isActive
                ? 'alf-sidebar-icon-active'
                : 'alf-sidebar-icon-idle group-hover:bg-white/15 group-hover:text-white'
            }`}
          >
            {entry.icon}
          </span>
          {!isCompactRail && (
            <span className="whitespace-nowrap truncate leading-snug">{entry.label}</span>
          )}
        </span>
        {entry.badge !== undefined && entry.badge > 0 && (
          <span
            key={entry.key === 'contributions' ? `contrib-badge-${pendingContribPopKey}` : undefined}
            className={`relative rounded-full text-[10px] font-bold font-mono-tabular shrink-0 ${badgeColor} ${
              entry.key === 'contributions' && pendingContribArriving
                ? 'pending-header-badge-pulse'
                : entry.key === 'contributions' && pendingContribPopKey > 0
                ? 'pending-badge-pop'
                : ''
            } ${
              isCompactRail
                ? 'absolute -top-1 -right-1 px-1.5 py-0.25'
                : 'px-1.5 py-0.5'
            }`}
          >
            <span className="relative z-10">{entry.badge}</span>
          </span>
        )}
      </button>
    );
  };

  const renderSidebar = (isCompactRail: boolean) => (
    <div className="flex flex-col h-full justify-between alf-sidebar text-slate-100 border-r">
      <div className={`space-y-4 overflow-y-auto ${isCompactRail ? 'p-2.5' : 'p-4'}`}>
        {/* Brand + Collapse Toggle */}
        <div
          className={`flex items-center pb-3 border-b border-white/10 ${
            isCompactRail ? 'justify-center flex-col gap-2' : 'justify-between gap-2'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/assets/aistudio/loog_6003b99d.jpg"
              alt="Al-Furqaan Logo"
              className="w-9 h-9 rounded-full object-cover border-2 border-amber-400/70 bg-white shrink-0"
            />
            {!isCompactRail && (
              <div className="min-w-0">
                <div className="text-sm font-bold text-white leading-snug truncate">
                  {t.appName}
                </div>
                <div className="text-[11px] alf-sidebar-accent-text leading-snug truncate">
                  {t.appSubtitle}
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setSidebarCollapsed((prev) => !prev)}
            title={isCompactRail ? t.nav.expandSidebar : t.nav.collapseSidebar}
            aria-label={isCompactRail ? t.nav.expandSidebar : t.nav.collapseSidebar}
            className="hidden lg:inline-flex p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors shrink-0 cursor-pointer"
          >
            {isCompactRail ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            className="lg:hidden p-1.5 rounded-lg text-slate-300 hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Main Direct Navigation Links */}
        <nav aria-label={t.appSubtitle} className="space-y-1">
          {mainSidebarItems.map((entry) => renderSidebarItem(entry, isCompactRail))}
        </nav>

        {!isCompactRail && <PWAInstallButton label={t.actions.installApp} />}
      </div>

      {/* Bottom Settings, Help & Profile Controls */}
      <div className={`border-t border-white/10 space-y-2.5 ${isCompactRail ? 'p-2.5' : 'p-3.5'}`}>
        <div className="space-y-1">
          {bottomSidebarItems.map((entry) => renderSidebarItem(entry, isCompactRail))}
        </div>

        <div className="pt-2 border-t border-white/10 space-y-2.5">
          {!isCompactRail ? (
            <button
              type="button"
              onClick={() => setLang((prev) => (prev === 'om' ? 'en' : 'om'))}
              className="w-full py-1.5 px-3 rounded-lg border border-white/25 alf-sidebar-surface text-xs font-semibold text-white hover:bg-white/15 transition-colors cursor-pointer"
            >
              {lang === 'om' ? 'Switch Language: EN' : 'Afaan Jijjiiri: OM'}
            </button>
          ) : (
            <div className="flex flex-col items-center">
              <button
                type="button"
                onClick={() => setLang((prev) => (prev === 'om' ? 'en' : 'om'))}
                title="Language"
                className="px-2 py-1 rounded-lg border border-white/25 alf-sidebar-surface text-[11px] font-semibold text-white hover:bg-white/15 cursor-pointer"
              >
                {lang === 'om' ? 'EN' : 'OM'}
              </button>
            </div>
          )}

          <div
            className={`flex items-center ${
              isCompactRail ? 'flex-col gap-2' : 'justify-between gap-2'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <img
                src="/assets/aistudio/loog_6003b99d.jpg"
                alt="Al-Furqaan Profile"
                title={resolvedUserDisplayName}
                className="w-8 h-8 rounded-full object-cover border border-white/60 bg-white shrink-0"
              />
              {!isCompactRail && (
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white leading-tight truncate">
                    {resolvedUserDisplayName}
                  </div>
                  <div className="text-[11px] alf-sidebar-accent-text leading-tight truncate">
                    {roleLabel}
                  </div>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => void signOut(auth)}
              title={t.actions.signOut}
              className="p-2 rounded-lg text-slate-300 hover:text-rose-400 hover:bg-white/10 shrink-0 transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex alf-canvas">
      {/* Desktop Collapsible Sidebar */}
      <aside
        className={`no-print hidden lg:block shrink-0 sticky top-0 h-screen transition-[width] duration-200 z-40 ${
          sidebarCollapsed ? 'w-[76px]' : 'w-[260px]'
        }`}
      >
        {renderSidebar(sidebarCollapsed)}
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 alf-backdrop backdrop-blur-xs"
            onClick={() => setMobileNavOpen(false)}
          />
          <div className="relative w-[272px] max-w-[86vw] h-full z-10">{renderSidebar(false)}</div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Single Clean Top Header Bar: Route Title + Search + Ethiopian Period + Primary + Actions */}
        <header className="no-print sticky top-0 z-30 alf-surface border-b px-4 sm:px-6 py-2.5">
          <div className="flex flex-wrap lg:flex-nowrap items-center justify-between gap-2.5 sm:gap-3">
            {/* Zone 1: Menu toggle + Active View Title */}
            <div className="flex items-center gap-2.5 min-w-0 shrink-0">
              <button
                type="button"
                onClick={() => setMobileNavOpen(true)}
                aria-label="Open menu"
                className="lg:hidden p-2 rounded-lg border alf-border alf-text-secondary hover:opacity-80 shrink-0 cursor-pointer"
              >
                <Menu className="w-4 h-4" />
              </button>
              <h1 className="text-sm sm:text-base font-bold alf-text-primary whitespace-nowrap truncate max-w-[200px] sm:max-w-[240px]">
                {allTabLabels[activeTab]}
              </h1>
            </div>

            {/* Zone 2: Global Search + Active Ethiopian Period Selector */}
            <div className="flex items-center gap-2 flex-1 min-w-[240px] max-w-2xl order-3 lg:order-2 w-full lg:w-auto">
              <div className="relative flex-1 min-w-[140px]">
                <Search className="w-3.5 h-3.5 alf-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={globalSearch}
                  onFocus={() => setSearchDropdownOpen(true)}
                  onBlur={() => setTimeout(() => setSearchDropdownOpen(false), 160)}
                  onChange={(e) => {
                    setGlobalSearch(e.target.value);
                    setSearchDropdownOpen(true);
                  }}
                  placeholder={
                    lang === 'om'
                      ? 'Barbaadi (maqaa, ID, nagahee)...'
                      : 'Search member, ID, receipt...'
                  }
                  aria-label={lang === 'om' ? 'Barbaacha Waliigalaa' : 'Global Search'}
                  className="w-full rounded-lg border alf-border alf-surface-muted pl-8 pr-7 py-1.5 text-xs alf-text-primary placeholder:alf-text-muted focus:outline-none focus:ring-2 focus:ring-emerald-600/35"
                />
                {globalSearch && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => {
                      setGlobalSearch('');
                      setSearchDropdownOpen(false);
                    }}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 alf-text-muted hover:alf-text-primary cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}

                {searchDropdownOpen && globalSearch.trim().length > 0 && (
                  <div className="no-print absolute left-0 right-0 top-full mt-1.5 rounded-xl border alf-border alf-surface shadow-xl z-50 overflow-hidden max-h-80 overflow-y-auto">
                    {globalSearchMatches.members.length === 0 &&
                    globalSearchMatches.contributions.length === 0 ? (
                      <div className="px-3 py-3 text-xs alf-text-muted">
                        {lang === 'om' ? 'Bu’aan hin argamne.' : 'No matching records.'}
                      </div>
                    ) : (
                      <div className="divide-y alf-border">
                        {globalSearchMatches.members.length > 0 && (
                          <div className="p-1.5">
                            <div className="px-2 py-1 text-[10px] font-bold alf-text-muted">
                              {t.nav.members}
                            </div>
                            {globalSearchMatches.members.map((m) => (
                              <button
                                key={m.id}
                                type="button"
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => {
                                  setGlobalSearch(m.memberId);
                                  setActiveTab('members');
                                  setSearchDropdownOpen(false);
                                }}
                                className="w-full text-left px-2.5 py-1.5 rounded-lg hover:alf-surface-muted flex items-center justify-between gap-2 text-xs cursor-pointer"
                              >
                                <span className="font-semibold alf-text-primary truncate">
                                  {m.fullName}
                                </span>
                                <span className="font-mono-tabular text-[11px] alf-text-brand shrink-0">
                                  {m.memberId}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                        {globalSearchMatches.contributions.length > 0 && (
                          <div className="p-1.5">
                            <div className="px-2 py-1 text-[10px] font-bold alf-text-muted">
                              {t.nav.contributions}
                            </div>
                            {globalSearchMatches.contributions.map((c) => (
                              <button
                                key={c.id}
                                type="button"
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => {
                                  setGlobalSearch(c.receiptNumber);
                                  setContributionsStatusHint('all');
                                  setActiveTab('contributions');
                                  setSearchDropdownOpen(false);
                                }}
                                className="w-full text-left px-2.5 py-1.5 rounded-lg hover:alf-surface-muted flex items-center justify-between gap-2 text-xs cursor-pointer"
                              >
                                <span className="truncate alf-text-primary">
                                  <span className="font-mono-tabular font-semibold">
                                    {c.receiptNumber}
                                  </span>{' '}
                                  · {c.memberName}
                                </span>
                                <span className="font-mono-tabular text-[11px] text-emerald-700 dark:text-emerald-400 shrink-0">
                                  {formatETB(c.amountETB)}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Active Ethiopian Period Selector (defaults to current period) */}
              <div className="inline-flex items-center rounded-lg border alf-border alf-surface-muted px-2.5 py-1.5 gap-1 text-xs shrink-0">
                <Calendar className="w-3.5 h-3.5 alf-text-brand shrink-0" />
                <select
                  aria-label={t.labels.ethiopianMonth}
                  value={activeEthMonth}
                  onChange={(e) => setActiveEthMonth(e.target.value)}
                  className="bg-transparent font-semibold alf-text-primary focus:outline-none cursor-pointer"
                >
                  {ETHIOPIAN_MONTHS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
                <span className="alf-text-muted">/</span>
                <select
                  aria-label={t.labels.ethiopianYear}
                  value={activeEthYear}
                  onChange={(e) => setActiveEthYear(Number(e.target.value))}
                  className="bg-transparent font-mono-tabular font-semibold alf-text-primary focus:outline-none cursor-pointer"
                >
                  {availableEthYears.map((yr) => (
                    <option key={yr} value={yr}>
                      {yr}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Zone 3: Pending Counter, Easy Links Access, Primary + Actions & Compact Utilities */}
            <div className="flex items-center gap-1.5 sm:gap-2 order-2 lg:order-3 shrink-0">
              {pendingContributionsCount > 0 && (
                <button
                  key={`header-pending-${pendingContribPopKey}`}
                  type="button"
                  onClick={() => {
                    setContributionsStatusHint('pending');
                    setActiveTab('contributions');
                  }}
                  title={
                    lang === 'om'
                      ? `Kaffaltiiwwan eegamaa jiran (${pendingContributionsCount})`
                      : `Pending payments (${pendingContributionsCount})`
                  }
                  aria-label={
                    lang === 'om'
                      ? `Kaffaltiiwwan eegamaa jiran ${pendingContributionsCount}`
                      : `${pendingContributionsCount} pending payments`
                  }
                  className={`inline-flex items-center gap-1.5 rounded-full border border-amber-300/90 bg-amber-50 hover:bg-amber-100 dark:border-amber-500/45 dark:bg-amber-500/15 dark:hover:bg-amber-500/25 px-2.5 py-1 text-xs font-bold text-amber-800 dark:text-amber-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    pendingContribArriving ? 'pending-header-badge-pulse' : ''
                  }`}
                >
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                  <span className="font-mono-tabular">{pendingContributionsCount}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setActiveTab('memberCards')}
                title={t.nav.memberCards}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'memberCards'
                    ? 'alf-badge-brand shadow-xs'
                    : 'alf-border alf-surface hover:alf-surface-muted alf-text-brand'
                }`}
              >
                <Link2 className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">
                  {lang === 'om' ? 'Liinkiilee' : 'Links'}
                </span>
              </button>

              {canWrite && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingMember(null);
                      setMemberModalOpen(true);
                    }}
                    title={t.actions.addMember}
                    className="hidden sm:inline-flex items-center gap-1 rounded-lg border alf-border alf-surface hover:alf-surface-muted px-2.5 py-1.5 text-xs font-semibold alf-text-primary transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5 alf-text-brand" />
                    <span className="hidden xl:inline">{t.actions.addMember}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingContribution(null);
                      setPreselectedMember(null);
                      setPreselectedPeriod(null);
                      setContributionModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">{t.actions.recordPayment}</span>
                  </button>
                </>
              )}

              {allowedPreviewRoles.length > 1 && (
                <div className="hidden xl:flex items-center gap-1 rounded-lg border alf-border alf-surface-muted px-2 py-1 text-xs shrink-0">
                  <Eye className="w-3.5 h-3.5 alf-text-brand shrink-0" />
                  <select
                    aria-label={t.workbench.viewRoleLabel}
                    value={effectiveViewRole}
                    onChange={(e) => setPreviewRole(e.target.value as ResolvedUserRole)}
                    className="bg-transparent text-xs font-semibold alf-text-primary focus:outline-none cursor-pointer"
                  >
                    {allowedPreviewRoles.map((r) => (
                      <option key={r} value={r}>
                        {t.workbench.roles[r]}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <button
                type="button"
                onClick={() => setCurrencyMode((prev) => (prev === 'ETB' ? 'USD' : 'ETB'))}
                title={t.fx.rateTooltip}
                className="hidden md:inline-flex items-center gap-1 rounded-lg border alf-border alf-surface-muted px-2 py-1.5 text-xs font-bold alf-text-primary hover:opacity-85 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Coins className="w-3.5 h-3.5 alf-text-gold shrink-0" />
                <span>{currencyMode}</span>
              </button>

              {!isReadOnly && (
                <button
                  type="button"
                  onClick={() => setQuickScannerOpen(true)}
                  title={
                    lang === 'om'
                      ? 'Kaardii CR80 QR iskaani (Argama Fi Mirkaneessa)'
                      : 'Scan CR80 Member Card QR (Attendance & Verification)'
                  }
                  aria-label={
                    lang === 'om'
                      ? 'Kaardii QR Iskaani'
                      : 'Scan QR Card'
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4AF37]/50 bg-[#FAF7EC] dark:bg-[#1E293B] hover:bg-[#F3EBD2] dark:hover:bg-[#27354D] px-2.5 py-1.5 text-xs font-bold text-[#071B3D] dark:text-[#FACC15] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <QrCode className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden xl:inline">
                    {lang === 'om' ? 'QR Iskaani' : 'Scan QR'}
                  </span>
                </button>
              )}

              <AppRefreshButton
                label={t.actions.refreshApp}
                refreshingLabel={t.actions.refreshingApp}
                variant="header"
              />

              <ThemeSwitcher
                theme={themeMode}
                onChange={setThemeMode}
                lang={lang}
                variant="header"
              />

              <div
                title={`${resolvedUserDisplayName} · ${headerRoleText}`}
                className="hidden sm:flex items-center justify-center h-8 w-8 rounded-full border alf-border alf-surface-muted text-xs font-bold alf-text-primary shrink-0"
              >
                {resolvedUserDisplayName.trim().charAt(0).toUpperCase() || 'M'}
              </div>
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-[1400px] w-full mx-auto">
          {queueBannerNotice && (
            <div
              role="status"
              className="no-print mb-4 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-3 flex items-center justify-between gap-3 text-xs text-emerald-800 dark:text-emerald-200"
            >
              <div className="flex items-center gap-2 min-w-0">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <span>{queueBannerNotice}</span>
              </div>
              <button
                type="button"
                onClick={() => setQueueBannerNotice(null)}
                aria-label="Dismiss notice"
                className="p-1 rounded-lg hover:bg-emerald-500/15 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {isFinanceOfficer && highValuePendingBanner && (
            <div className="no-print mb-5 rounded-xl border alf-badge-gold px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg alf-btn-primary shrink-0">
                  <BellRing className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-bold alf-text-brand">
                    {t.desktopAlerts.newHighValueBanner}
                  </div>
                  <div className="text-xs alf-text-secondary mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="font-semibold alf-text-primary">
                      {highValuePendingBanner.memberName} ({highValuePendingBanner.memberId})
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-tabular font-bold text-amber-800 dark:text-amber-300">
                      {formatETB(highValuePendingBanner.amountETB)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-tabular alf-text-muted">
                      {highValuePendingBanner.receiptNumber}
                    </span>
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {notificationPermission === 'default' && (
                  <button
                    type="button"
                    onClick={() => void handleRequestDesktopPermission()}
                    className="inline-flex items-center gap-1.5 rounded-lg border alf-border alf-surface px-3 py-1.5 text-xs font-semibold alf-text-primary hover:opacity-85 whitespace-nowrap shrink-0"
                  >
                    <Bell className="w-3.5 h-3.5 alf-text-gold" />
                    <span>{t.desktopAlerts.enableBtn}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('contributions');
                    setHighValuePendingBanner(null);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg alf-btn-primary px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0"
                >
                  <span>{t.desktopAlerts.reviewBtn}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setHighValuePendingBanner(null)}
                  aria-label="Dismiss alert"
                  className="p-1.5 rounded-lg alf-text-muted hover:opacity-80 shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {staffRoleMismatchBanner && userRole === 'member' && (
            <div
              role="status"
              className="no-print rounded-xl border border-amber-300 dark:border-amber-800/70 bg-amber-50/90 dark:bg-amber-950/35 px-4 py-3 flex items-center justify-between gap-3 text-xs text-amber-900 dark:text-amber-200"
            >
              <span>{t.auth.staffRolePendingNotice}</span>
              <button
                type="button"
                onClick={() => setStaffRoleMismatchBanner(false)}
                aria-label="Dismiss notice"
                className="p-1 rounded-lg text-amber-700 dark:text-amber-300 hover:bg-amber-200/40 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {activeTab === 'dashboard' && (
            <DashboardView
              members={members}
              pledges={pledges}
              pledgeHistory={visiblePledgeHistory}
              obligations={obligations}
              contributions={contributions}
              centerSettings={centerSettings}
              loading={dataLoading}
              canWrite={canWrite}
              canManageFinance={canManageFinance}
              suggestedMemberCode={suggestedMemberCode}
              currency={currencyMode}
              lang={lang}
              onOpenNewContribution={() => {
                setEditingContribution(null);
                setPreselectedMember(null);
                setPreselectedPeriod(null);
                setContributionModalOpen(true);
              }}
              onOpenNewMember={() => {
                setEditingMember(null);
                setMemberModalOpen(true);
              }}
              onOpenNewPledge={() => {
                setEditingPledge(null);
                setPreselectedPledgeMember(null);
                setPledgeModalOpen(true);
              }}
              onNavigateTab={(tab) => setActiveTab(tab)}
              selectedMonth={activeEthMonth}
              selectedYear={activeEthYear}
              onPeriodChange={(mo, yr) => {
                setActiveEthMonth(mo);
                setActiveEthYear(yr);
              }}
              currentUserUid={user?.uid}
              currentUserName={user?.displayName || user?.email || undefined}
              canViewAttendance={realIsAuditor}
              canDeleteAttendance={canDelete}
              onInspectVerifyToken={(token) => setVerifyToken(token)}
            />
          )}

          {activeTab === 'members' && (
            <MembersView
              members={members}
              publicRegistrations={publicRegistrations}
              onApprovePublicRegistration={
                canManageFinance ? handleApprovePublicRegistration : undefined
              }
              onRejectPublicRegistration={
                canManageFinance ? handleRejectPublicRegistration : undefined
              }
              contributions={contributions}
              pledges={pledges}
              pledgeHistory={visiblePledgeHistory}
              obligations={obligations}
              auditLogs={auditLogs}
              centerSettings={centerSettings}
              loading={dataLoading}
              isAdmin={isAdmin}
              canManageFinance={canManageFinance}
              canWrite={canWrite}
              canDelete={canDelete}
              sharedSequence={memberSequence}
              suggestedMemberCode={suggestedMemberCode}
              canEditContribution={canEditContributionRecord}
              currency={currencyMode}
              lang={lang}
              onAddMember={() => {
                setEditingMember(null);
                setMemberModalOpen(true);
              }}
              onBulkImportMembers={handleBulkImportMembers}
              onResequenceMemberCodes={handleResequenceMemberCodes}
              onEditMember={(member) => {
                setEditingMember(member);
                setMemberModalOpen(true);
              }}
              onDeleteMember={handleDeleteMember}
              onRecordForMember={(member, period) => {
                setEditingContribution(null);
                setPreselectedMember(member);
                setPreselectedPeriod(period || null);
                setContributionModalOpen(true);
              }}
              onEditContribution={(c) => {
                setEditingContribution(c);
                setPreselectedMember(null);
                setPreselectedPeriod(null);
                setContributionModalOpen(true);
              }}
              onManagePledge={(member) => {
                const existing =
                  pledges.find((p) => p.memberId === member.memberId && p.status === 'active') ||
                  pledges.find((p) => p.memberId === member.memberId) ||
                  null;
                setEditingPledge(existing);
                setPreselectedPledgeMember(member);
                setPledgeModalOpen(true);
              }}
              onOpenMemberCards={() => setActiveTab('memberCards')}
              globalSearch={globalSearch}
            />
          )}

          {activeTab === 'pledges' && (
            <MonthlyPledgesView
              members={members}
              pledges={pledges}
              pledgeHistory={visiblePledgeHistory}
              contributions={contributions}
              centerSettings={centerSettings}
              currency={currencyMode}
              loading={dataLoading}
              canWrite={canManageFinance}
              lang={lang}
              onAddPledge={() => {
                setEditingPledge(null);
                setPreselectedPledgeMember(null);
                setPledgeModalOpen(true);
              }}
              onAmendPledge={(pledge) => {
                setEditingPledge(pledge);
                setPreselectedPledgeMember(null);
                setPledgeModalOpen(true);
              }}
              onPayPeriod={
                canWrite
                  ? (member, period) => {
                      setEditingContribution(null);
                      setPreselectedMember(member);
                      setPreselectedPeriod(period);
                      setContributionModalOpen(true);
                    }
                  : undefined
              }
              onChangeStatus={handleChangePledgeStatus}
              onGenerateObligations={handleGenerateObligations}
              onSetAllBankTransfer={handleSetAllPaymentMethodBankTransfer}
              globalSearch={globalSearch}
            />
          )}

          {activeTab === 'timeline' && (
            <PledgeTimelineView
              members={members}
              pledges={pledges}
              pledgeHistory={visiblePledgeHistory}
              lang={lang}
            />
          )}

          {activeTab === 'collections' && (
            <MonthlyCollectionsView
              members={members}
              pledges={pledges}
              pledgeHistory={visiblePledgeHistory}
              obligations={obligations}
              contributions={contributions}
              centerSettings={centerSettings}
              loading={dataLoading}
              canWrite={canManageFinance}
              canEditContribution={canEditContributionRecord}
              lang={lang}
              onGenerateObligations={handleGenerateObligations}
              onPayObligation={(member, period) => {
                setEditingContribution(null);
                setPreselectedMember(member);
                setPreselectedPeriod(period);
                setContributionModalOpen(true);
              }}
              onEditContribution={(c) => {
                setEditingContribution(c);
                setPreselectedMember(null);
                setPreselectedPeriod(null);
                setContributionModalOpen(true);
              }}
              selectedMonth={activeEthMonth}
              selectedYear={activeEthYear}
              onPeriodChange={(mo, yr) => {
                setActiveEthMonth(mo);
                setActiveEthYear(yr);
              }}
              globalSearch={globalSearch}
            />
          )}

          {activeTab === 'contributions' && (
            <ContributionsView
              contributions={contributions}
              members={members}
              pledges={pledges}
              pledgeHistory={visiblePledgeHistory}
              obligations={obligations}
              notifications={notifications}
              centerSettings={centerSettings}
              loading={dataLoading}
              isAdmin={isAdmin}
              canVerify={canManageFinance}
              canWrite={canWrite}
              canDelete={canDelete}
              desktopAlertsConfig={desktopAlertsConfig}
              notificationPermission={notificationPermission}
              onRequestDesktopPermission={handleRequestDesktopPermission}
              lang={lang}
              onAddContribution={() => {
                setEditingContribution(null);
                setPreselectedMember(null);
                setPreselectedPeriod(null);
                setContributionModalOpen(true);
              }}
              onEditContribution={(c) => {
                setEditingContribution(c);
                setPreselectedMember(null);
                setPreselectedPeriod(null);
                setContributionModalOpen(true);
              }}
              onQuickVerify={handleQuickVerifyContribution}
              onVerifyAllPending={handleVerifyAllPendingContributions}
              onVoidContribution={handleVoidContribution}
              onDeleteContribution={handleDeleteContribution}
              onSetAllBankTransfer={handleSetAllPaymentMethodBankTransfer}
              onCreateNotifications={handleCreateNotifications}
              onOpenNotifications={() => setActiveTab('notifications')}
              globalSearch={globalSearch}
              initialStatusFilter={contributionsStatusHint}
            />
          )}

          {activeTab === 'reports' && (
            <ReportsView
              members={members}
              pledges={pledges}
              pledgeHistory={visiblePledgeHistory}
              obligations={obligations}
              contributions={contributions}
              centerSettings={centerSettings}
              workspaceSync={workspaceSync}
              canEditMember={canEditMemberRecord}
              canEditAccountEmail={isFinanceOfficer}
              onQuickUpdateMember={handleQuickUpdateMember}
              subNavStyle={subNavStyle}
              onOpenMemberCards={() => setActiveTab('memberCards')}
              lang={lang}
            />
          )}

          {activeTab === 'memberCards' && (
            <MemberIdCardReportView
              members={members}
              contributions={contributions}
              centerSettings={centerSettings}
              loading={dataLoading}
              lang={lang}
              onOpenVerification={(token) => {
                const url = new URL(window.location.href);
                url.searchParams.set('verify', token);
                window.history.pushState({}, '', url.pathname + url.search);
                setVerifyToken(token);
              }}
            />
          )}

          {activeTab === 'notifications' && (
            <NotificationsView
              notifications={notifications}
              members={members}
              pledges={pledges}
              pledgeHistory={visiblePledgeHistory}
              obligations={obligations}
              contributions={contributions}
              centerSettings={centerSettings}
              loading={dataLoading}
              canWrite={canManageFinance}
              canDelete={canDelete}
              canManageDesktopAlerts={isFinanceOfficer}
              desktopAlertsConfig={desktopAlertsConfig}
              notificationPermission={notificationPermission}
              onUpdateDesktopAlertsConfig={handleUpdateDesktopAlertsConfig}
              onRequestDesktopPermission={handleRequestDesktopPermission}
              onTestDesktopNotification={handleTestDesktopNotification}
              lang={lang}
              onCreateNotifications={handleCreateNotifications}
              onMarkAsRead={handleMarkNotificationRead}
              onMarkAllAsRead={handleMarkAllNotificationsRead}
              onMarkNotificationsSent={handleMarkNotificationsSent}
              onDeleteNotifications={handleDeleteNotifications}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsView
              centerSettings={centerSettings}
              admins={admins}
              auditLogs={auditLogs}
              isAdmin={isAdmin}
              isOwner={isOwner}
              userRoleLabel={roleLabel}
              currentUserEmail={(user.email || '').toLowerCase()}
              lang={lang}
              onSaveSettings={handleSaveSettings}
              onGrantAdmin={handleGrantAdmin}
              onRevokeAdmin={handleRevokeAdmin}
            />
          )}

          {activeTab === 'help' && (
            <HelpView
              centerName={centerSettings.centerName || t.centerDefaultName}
              roleLabel={roleLabel}
              lang={lang}
              onNavigateTab={(tab) => setActiveTab(tab)}
              onOpenPayPortal={() => setVerifyToken('pay')}
              onOpenPublicPortal={() => setVerifyToken('portal')}
            />
          )}
        </main>
      </div>

      {/* Offline Status & Field-Sync Queue HUD */}
      {(!isOnline || offlineQueue.queue.length > 0) && (
        <div className="no-print fixed bottom-4 left-4 z-50 max-w-sm rounded-xl border alf-border alf-surface shadow-xl overflow-hidden">
          <div
            className={`px-3.5 py-2 flex items-center justify-between gap-3 text-xs font-bold ${
              !isOnline ? 'bg-amber-600 text-white' : 'alf-btn-primary'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {!isOnline ? (
                <WifiOff className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <RefreshCw
                  className={`w-3.5 h-3.5 shrink-0 ${offlineQueue.syncing ? 'animate-spin' : ''}`}
                />
              )}
              <span className="truncate">
                {!isOnline ? t.labels.offlineBanner : t.offlineQueue.title}
              </span>
            </div>
            {offlineQueue.queue.length > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-black/20 font-mono-tabular text-[11px] shrink-0">
                {offlineQueue.queue.length}
              </span>
            )}
          </div>

          {offlineQueue.queue.length > 0 && (
            <div className="p-3 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold alf-text-secondary">
                  {offlineQueue.syncing
                    ? t.offlineQueue.syncing
                    : `${offlineQueue.queue.length} ${t.offlineQueue.pendingCount}`}
                </span>
                {isOnline && (
                  <button
                    type="button"
                    disabled={offlineQueue.syncing}
                    onClick={() => void offlineQueue.flushNow()}
                    className="inline-flex items-center gap-1 rounded-md alf-btn-accent px-2.5 py-1 text-[11px] font-bold disabled:opacity-60"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>{t.offlineQueue.syncNowBtn}</span>
                  </button>
                )}
              </div>

              <div className="max-h-36 overflow-y-auto space-y-1.5">
                {offlineQueue.queue.map((item) => (
                  <div
                    key={item.queueId}
                    className="rounded-lg border alf-border alf-surface-muted px-2.5 py-1.5 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold alf-text-primary truncate">
                        {item.payload.memberName} ({item.payload.memberId})
                      </div>
                      <div className="text-[11px] font-mono-tabular alf-text-muted truncate">
                        {item.payload.receiptNumber} · {formatETB(item.payload.amountETB)}
                        {item.payload.transactionReference
                          ? ` · ${item.payload.transactionReference}`
                          : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => offlineQueue.removeItem(item.queueId)}
                      title={t.offlineQueue.removeItem}
                      aria-label={t.offlineQueue.removeItem}
                      className="p-1 rounded text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Modals */}
      <MemberModal
        isOpen={memberModalOpen}
        onClose={() => {
          setMemberModalOpen(false);
          if (registerToken) {
            clearRegisterQueryParam();
          }
        }}
        onSave={async (data, options) => {
          if (registerToken && !editingMember && isReadOnly) {
            return await handleSubmitPublicRegistration(data, registerToken);
          }
          await handleSaveMember(data, options);
        }}
        editingMember={editingMember}
        existingMembers={registerToken && !editingMember && isReadOnly ? [] : members}
        suggestedCode={suggestedMemberCode}
        canEditMemberId={canManageFinance}
        defaultFullName={userDisplayNameOverride || user.displayName || ''}
        defaultAccountType={userAccountType}
        defaultOrganizationName={userOrganizationName}
        defaultAccountEmail={userProfileEmail || user.email || ''}
        defaultTelegramUsername={userTelegramOverride}
        defaultWhatsappPhone={userWhatsappOverride}
        initialDefaults={
          parsedRegistrationInvite
            ? {
                monthlyPledgeETB: parsedRegistrationInvite.defaultPledgeETB,
                category: parsedRegistrationInvite.defaultCategory,
              }
            : null
        }
        isFullPageRegistration={Boolean(registerToken) && !editingMember}
        isPublicIntakeMode={Boolean(registerToken && !editingMember && isReadOnly)}
        isReadOnlyUser={isReadOnly}
        operatorUid={user?.uid || null}
        onRememberOperatorSocial={({ telegramUsername, whatsappPhone }) => {
          if (telegramUsername) setUserTelegramOverride(telegramUsername);
          if (whatsappPhone) setUserWhatsappOverride(whatsappPhone);
          if (user?.uid) {
            saveOperatorSocialContact(user.uid, {
              telegram: telegramUsername,
              whatsapp: whatsappPhone,
            });
            const updates: Record<string, string> = { updatedAt: new Date().toISOString() };
            if (telegramUsername) updates.telegramUsername = telegramUsername;
            if (whatsappPhone) updates.whatsappPhone = whatsappPhone;
            void updateDoc(doc(db, 'users', user.uid), updates).catch(() => undefined);
          }
        }}
        lang={lang}
      />

      <PledgeModal
        isOpen={pledgeModalOpen}
        onClose={() => setPledgeModalOpen(false)}
        onSave={handleSavePledge}
        members={members}
        existingPledges={pledges}
        editingPledge={editingPledge}
        preselectedMember={preselectedPledgeMember}
        suggestedPledgeRef={suggestedPledgeRef}
        lang={lang}
      />

      <ContributionModal
        isOpen={contributionModalOpen}
        onClose={() => setContributionModalOpen(false)}
        onSave={handleSaveContribution}
        members={members}
        contributions={contributions}
        pledges={pledges}
        pledgeHistory={visiblePledgeHistory}
        obligations={obligations}
        centerSettings={centerSettings}
        editingContribution={editingContribution}
        preselectedMember={preselectedMember}
        preselectedPeriod={preselectedPeriod}
        suggestedReceiptNo={suggestedReceiptNo}
        canVerify={canManageFinance}
        isFinanceOfficer={isFinanceOfficer}
        canEditReceiptNumber={canManageFinance}
        isOnline={isOnline}
        queuedRefs={offlineQueue.queue.map((q) => ({
          transactionReference: q.payload.transactionReference,
          receiptNumber: q.payload.receiptNumber,
          memberName: q.payload.memberName,
        }))}
        currency={currencyMode}
        lang={lang}
      />

      <QrBadgeScannerModal
        isOpen={quickScannerOpen}
        lang={lang}
        defaultMode="attendance"
        onClose={() => setQuickScannerOpen(false)}
        onScannedToken={(token) => {
          setQuickScannerOpen(false);
          const url = new URL(window.location.href);
          url.searchParams.set('verify', token);
          window.history.pushState({}, '', url.pathname + url.search);
          setVerifyToken(token);
        }}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppContent />
    </ErrorBoundary>
  );
}
