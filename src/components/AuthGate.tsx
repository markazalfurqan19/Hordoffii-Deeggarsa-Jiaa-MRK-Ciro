import React, { useEffect, useState } from 'react';
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
} from 'firebase/auth';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { CheckCircle2, Eye, EyeOff, IdCard, Landmark, Loader2, Send } from 'lucide-react';
import {
  OperationType,
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  setWorkspaceAccessToken,
} from '../firebase';
import { Language, TRANSLATIONS } from '../i18n';
import { SCHEMA_LIMITS, SignInRoleChoice, UserAccountType } from '../types';
import {
  emailToProfileUsername,
  googleUserToProfileUsername,
  identifierToAuthEmail,
  telegramHandleToUsername,
  usernameToAuthEmail,
  validateEmailAddress,
  validateTelegramHandle,
} from '../utils/authUsername';
import { MemberRegistrationLinkPayload } from '../utils/registrationLink';
import {
  TelegramDetectedIdentity,
  detectAutomaticTelegramIdentity,
  generateAutoTelegramAccountSecret,
} from '../utils/telegramAuth';
import { AppTheme, ThemeSwitcher } from './ThemeSwitcher';

export interface SyncedAuthProfile {
  displayName: string;
  accountType?: UserAccountType;
  organizationName?: string;
  email?: string;
  telegramUsername?: string;
  whatsappPhone?: string;
  preferredSignInRole?: SignInRoleChoice;
  goToMemberRegistration?: boolean;
}

interface AuthGateProps {
  lang: Language;
  theme?: AppTheme;
  onChangeTheme?: (next: AppTheme) => void;
  onToggleLang: () => void;
  onProfileSynced?: (profile: SyncedAuthProfile) => void;
  onOpenPublicPortal?: () => void;
  onOpenPayPortal?: () => void;
  registrationInvite?: MemberRegistrationLinkPayload | null;
  isRegistrationFlow?: boolean;
  hasSavedRegistrationDraft?: boolean;
  onBackToRegistrationForm?: () => void;
}

type AuthMode = 'signin' | 'signup';

function getFirebaseErrorCode(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err) {
    return String((err as { code?: unknown }).code || '');
  }
  return '';
}

export const AuthGate: React.FC<AuthGateProps> = ({
  lang,
  theme = 'light',
  onChangeTheme,
  onToggleLang,
  onProfileSynced,
  onOpenPublicPortal,
  onOpenPayPortal,
  registrationInvite = null,
  isRegistrationFlow = false,
  hasSavedRegistrationDraft = false,
  onBackToRegistrationForm,
}) => {
  const isRegFlow = isRegistrationFlow || Boolean(registrationInvite);
  const [mode, setMode] = useState<AuthMode>(() => (isRegFlow ? 'signup' : 'signin'));
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState(() => {
    if (isRegFlow || typeof window === 'undefined') return '';
    try {
      const hint = new URLSearchParams(window.location.search).get('login') || '';
      return hint.trim().slice(0, SCHEMA_LIMITS.ADMIN_EMAIL);
    } catch {
      return '';
    }
  });
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [resetLoading, setResetLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [detectedTelegram] = useState<TelegramDetectedIdentity | null>(() =>
    detectAutomaticTelegramIdentity()
  );

  const t = TRANSLATIONS[lang];

  useEffect(() => {
    if (isRegFlow) {
      setMode('signup');
    }
  }, [isRegFlow]);

  useEffect(() => {
    if (!detectedTelegram) return;
    setFullName((prev) => (prev.trim() ? prev : detectedTelegram.fullName));
  }, [detectedTelegram]);

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setError(null);
    setInfoMessage(null);
  };

  const mapAuthError = (err: unknown): string => {
    const code = getFirebaseErrorCode(err);
    switch (code) {
      case 'auth/email-already-in-use':
        return t.auth.errUsernameTaken;
      case 'auth/invalid-credential':
      case 'auth/wrong-password':
      case 'auth/user-not-found':
      case 'auth/invalid-email':
        return t.auth.errInvalidCredentials;
      case 'auth/weak-password':
        return t.auth.errPasswordLength;
      case 'auth/too-many-requests':
        return t.auth.errTooManyRequests;
      case 'auth/operation-not-allowed':
      case 'auth/admin-restricted-operation':
        return t.auth.errProviderNotEnabled;
      default:
        return err instanceof Error ? err.message : t.auth.errInvalidCredentials;
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError(mode === 'signup' ? t.auth.errEmailInvalid : t.auth.errInvalidCredentials);
      return;
    }

    if (password.length < 6) {
      setError(t.auth.errPasswordLength);
      return;
    }

    if (mode === 'signin') {
      let authEmail: string;
      try {
        authEmail = identifierToAuthEmail(trimmedEmail);
      } catch {
        setError(t.auth.errInvalidCredentials);
        return;
      }

      setLoading(true);
      try {
        let cred;
        try {
          cred = await signInWithEmailAndPassword(auth, authEmail, password);
        } catch (primaryErr) {
          const code = getFirebaseErrorCode(primaryErr);
          const tgCheck = validateTelegramHandle(trimmedEmail);
          if (
            (code === 'auth/invalid-credential' || code === 'auth/user-not-found') &&
            tgCheck.valid
          ) {
            const tgAuthEmail = usernameToAuthEmail(telegramHandleToUsername(trimmedEmail));
            if (tgAuthEmail !== authEmail) {
              cred = await signInWithEmailAndPassword(auth, tgAuthEmail, password);
            } else {
              throw primaryErr;
            }
          } else {
            throw primaryErr;
          }
        }

        const realEmail =
          cred.user.email && !cred.user.email.endsWith('@users.alfurqaan.local')
            ? cred.user.email
            : undefined;
        onProfileSynced?.({
          displayName: cred.user.displayName || '',
          ...(realEmail ? { email: realEmail } : {}),
          preferredSignInRole: 'member',
          ...(isRegFlow ? { goToMemberRegistration: true } : {}),
        });
      } catch (err) {
        setError(mapAuthError(err));
      } finally {
        setLoading(false);
      }
      return;
    }

    // Standard Email & Password Sign-Up
    const cleanFullName = fullName.trim().slice(0, SCHEMA_LIMITS.MEMBER_FULL_NAME);
    if (!cleanFullName) {
      setError(t.auth.errFullNameRequired);
      return;
    }

    const emailCheck = validateEmailAddress(trimmedEmail);
    if (!emailCheck.valid) {
      setError(t.auth.errEmailInvalid);
      return;
    }

    setLoading(true);
    try {
      const cred = await createUserWithEmailAndPassword(auth, emailCheck.normalized, password);
      await updateProfile(cred.user, { displayName: cleanFullName });

      const cleanTelegram = detectedTelegram
        ? detectedTelegram.displayHandle.slice(0, SCHEMA_LIMITS.MEMBER_TELEGRAM)
        : '';

      onProfileSynced?.({
        displayName: cleanFullName,
        accountType: 'member',
        email: emailCheck.normalized,
        ...(cleanTelegram ? { telegramUsername: cleanTelegram } : {}),
        preferredSignInRole: 'member',
        goToMemberRegistration: true,
      });

      const now = new Date().toISOString();
      const userPath = `users/${cred.user.uid}`;
      const profilePayload: Record<string, string> = {
        username: emailToProfileUsername(emailCheck.normalized, cred.user.uid),
        displayName: cleanFullName,
        authMethod: 'email',
        accountType: 'member',
        email: emailCheck.normalized,
        createdAt: now,
        updatedAt: now,
      };
      if (cleanTelegram) {
        profilePayload.telegramUsername = cleanTelegram;
      }

      try {
        await setDoc(doc(db, 'users', cred.user.uid), profilePayload);
      } catch (profileErr) {
        try {
          handleFirestoreError(profileErr, OperationType.WRITE, userPath);
        } catch {
          // Account creation already succeeded in Firebase Auth; keep session active
        }
      }
    } catch (err) {
      setError(mapAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    setError(null);
    setInfoMessage(null);
    const emailCheck = validateEmailAddress(email);
    if (!emailCheck.valid) {
      setError(t.auth.resetNeedEmail);
      return;
    }

    setResetLoading(true);
    try {
      await sendPasswordResetEmail(auth, emailCheck.normalized);
      setInfoMessage(t.auth.resetSent);
    } catch (err) {
      setError(mapAuthError(err));
    } finally {
      setResetLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setGoogleLoading(true);
    setError(null);
    setInfoMessage(null);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      if (credential?.accessToken) {
        setWorkspaceAccessToken(credential.accessToken);
      }
      const userRef = doc(db, 'users', result.user.uid);
      const existingSnap = await getDoc(userRef).catch(() => null);
      const isNewProfile = !existingSnap || !existingSnap.exists();
      const googleEmail = (result.user.email || '').trim().toLowerCase().slice(0, 120);
      const cleanName = (
        result.user.displayName ||
        result.user.email?.split('@')[0] ||
        'Member'
      )
        .trim()
        .slice(0, SCHEMA_LIMITS.MEMBER_FULL_NAME);

      const cleanTgFromDetect = detectedTelegram?.displayHandle.slice(
        0,
        SCHEMA_LIMITS.MEMBER_TELEGRAM
      );

      if (isNewProfile) {
        const now = new Date().toISOString();
        const profileDoc: Record<string, string> = {
          username: googleUserToProfileUsername(result.user.email, result.user.uid),
          displayName: cleanName,
          authMethod: 'google',
          accountType: 'member',
          createdAt: now,
          updatedAt: now,
        };
        if (googleEmail) profileDoc.email = googleEmail;
        if (cleanTgFromDetect) profileDoc.telegramUsername = cleanTgFromDetect;
        await setDoc(userRef, profileDoc).catch(() => {});
      }

      const existingData = existingSnap?.exists()
        ? (existingSnap.data() as {
            displayName?: string;
            accountType?: UserAccountType;
            organizationName?: string;
            telegramUsername?: string;
            whatsappPhone?: string;
          })
        : null;

      onProfileSynced?.({
        displayName: existingData?.displayName || cleanName,
        accountType: existingData?.accountType || 'member',
        ...(existingData?.organizationName
          ? { organizationName: existingData.organizationName }
          : {}),
        ...(googleEmail ? { email: googleEmail } : {}),
        ...(existingData?.telegramUsername || cleanTgFromDetect
          ? { telegramUsername: existingData?.telegramUsername || cleanTgFromDetect }
          : {}),
        ...(existingData?.whatsappPhone ? { whatsappPhone: existingData.whatsappPhone } : {}),
        preferredSignInRole: existingData?.accountType === 'organization' ? 'organization' : 'member',
        goToMemberRegistration: isRegFlow || mode === 'signup',
      });
    } catch (err) {
      const code = getFirebaseErrorCode(err);
      if (code !== 'auth/popup-closed-by-user') {
        const message = err instanceof Error ? err.message : t.auth.popupError;
        setError(message);
      }
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleAutoTelegramQuickConnect = async () => {
    if (!detectedTelegram) return;
    setError(null);
    setInfoMessage(null);
    setLoading(true);
    const cleanFullName = (fullName.trim() || detectedTelegram.fullName).slice(
      0,
      SCHEMA_LIMITS.MEMBER_FULL_NAME
    );
    const normalizedUsername = telegramHandleToUsername(detectedTelegram.username);
    const cleanTelegram = detectedTelegram.displayHandle.slice(0, SCHEMA_LIMITS.MEMBER_TELEGRAM);
    const authEmail = usernameToAuthEmail(normalizedUsername);
    const secretPassword = generateAutoTelegramAccountSecret();

    try {
      const cred = await createUserWithEmailAndPassword(auth, authEmail, secretPassword);
      await updateProfile(cred.user, { displayName: cleanFullName });

      onProfileSynced?.({
        displayName: cleanFullName,
        accountType: 'member',
        telegramUsername: cleanTelegram,
        preferredSignInRole: 'member',
        goToMemberRegistration: true,
      });

      const now = new Date().toISOString();
      await setDoc(doc(db, 'users', cred.user.uid), {
        username: normalizedUsername,
        displayName: cleanFullName,
        authMethod: 'telegram',
        accountType: 'member',
        telegramUsername: cleanTelegram,
        createdAt: now,
        updatedAt: now,
      }).catch(() => {});
    } catch (err) {
      const code = getFirebaseErrorCode(err);
      if (code === 'auth/email-already-in-use') {
        setEmail(cleanTelegram);
        setMode('signin');
        setError(
          lang === 'om'
            ? `Telegram ${cleanTelegram} duraan galmaa'eera. Maaloo jecha iccitii keessaniin seenaa ykn Google fayyadamaa.`
            : `Telegram ${cleanTelegram} is already registered. Please sign in with your password or Google.`
        );
      } else {
        setError(mapAuthError(err));
      }
    } finally {
      setLoading(false);
    }
  };

  const busy = loading || googleLoading || resetLoading;

  return (
    <div className="min-h-screen alf-canvas flex flex-col">
      {/* Minimal international top bar */}
      <header className="w-full max-w-5xl mx-auto px-5 py-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <img
            src="/assets/aistudio/loog_6003b99d.jpg"
            alt="Al-Furqaan Logo"
            className="w-8 h-8 rounded-full object-cover border alf-border bg-white shrink-0"
          />
          <span className="text-sm font-bold tracking-tight alf-text-primary whitespace-nowrap">
            {t.appName}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {onChangeTheme && (
            <ThemeSwitcher
              theme={theme}
              onChange={onChangeTheme}
              lang={lang}
              variant="header"
            />
          )}
          <button
            type="button"
            onClick={onToggleLang}
            className="px-3 py-1.5 rounded-lg border alf-border alf-surface text-xs font-medium alf-text-secondary hover:opacity-85 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
          >
            {lang === 'om' ? 'English' : 'Afaan Oromoo'}
          </button>
        </div>
      </header>

      {/* Centered clean authentication card */}
      <main className="flex-1 flex flex-col items-center justify-center px-4 py-8">
        <div
          className={`w-full rounded-2xl border alf-border alf-surface shadow-xs overflow-hidden ${
            isRegFlow ? 'max-w-[440px]' : 'max-w-[400px]'
          }`}
        >
          {isRegFlow && (
            <div className="alf-geometric-banner px-6 py-5 text-white border-b-2 border-amber-400/70 space-y-3">
              <div className="flex items-center gap-3">
                <img
                  src="/assets/aistudio/loog_6003b99d.jpg"
                  alt="Al-Furqaan Logo"
                  className="w-11 h-11 rounded-full object-cover border-2 border-amber-400 bg-white shrink-0"
                />
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-amber-300 truncate">
                    {registrationInvite?.centerName || t.centerDefaultName}
                  </div>
                  <h1 className="text-lg font-extrabold tracking-tight text-white">
                    {lang === 'om' ? 'Fuula Galmee Miseensa Haaraa' : 'New Member Registration'}
                  </h1>
                </div>
              </div>

              {/* Unmistakable 2-Step Visual Progress */}
              <div className="grid grid-cols-2 gap-2 pt-1">
                <div className="rounded-lg bg-white/15 border border-amber-300/70 px-2.5 py-1.5 flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-amber-400 text-[#0B1F3A] text-[11px] font-extrabold flex items-center justify-center shrink-0">
                    1
                  </span>
                  <span className="text-[11px] font-bold text-white leading-tight">
                    {lang === 'om' ? 'Google ykn Imeelii' : 'Quick Sign In'}
                  </span>
                </div>
                <div className="rounded-lg bg-white/5 border border-white/20 px-2.5 py-1.5 flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-white/20 text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                    2
                  </span>
                  <span className="text-[11px] font-medium text-slate-200 leading-tight">
                    {lang === 'om' ? 'Unka Galmee Guuti' : 'Member Form'}
                  </span>
                </div>
              </div>
            </div>
          )}

          <div className="p-7 sm:p-8 space-y-5">
            {!isRegFlow ? (
              <div className="text-center space-y-1.5">
                <img
                  src="/assets/aistudio/loog_6003b99d.jpg"
                  alt="Al-Furqaan Logo"
                  className="w-11 h-11 rounded-full object-cover border border-amber-500/40 bg-white mx-auto mb-2.5"
                />
                <h1 className="text-xl font-semibold tracking-tight alf-text-primary">
                  {mode === 'signin' ? t.auth.standardSignInTitle : t.auth.standardSignUpTitle}
                </h1>
                <p className="text-xs alf-text-muted leading-relaxed">
                  {mode === 'signin'
                    ? t.auth.standardSignInSubtitle
                    : t.auth.standardSignUpSubtitle}
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                <p className="text-xs alf-text-secondary leading-relaxed">
                  {hasSavedRegistrationDraft
                    ? lang === 'om'
                      ? 'Odeeffannoon galmee keessan qophaa’eera! Google ykn Email’n seenaatii galmee keessan ofumaan xumuraa.'
                      : 'Your registration details are ready! Sign in with Google or Email below and your membership will be saved automatically.'
                    : lang === 'om'
                    ? 'Tarkaanfii 1: Eenyummaa keessan mirkaneessaa — sana booda unki galmee miseensa haaraa kallattumaan isiniif banama.'
                    : 'Step 1: Verify your account below — the New Member Registration form will open automatically right after.'}
                </p>
                {hasSavedRegistrationDraft && onBackToRegistrationForm && (
                  <button
                    type="button"
                    onClick={onBackToRegistrationForm}
                    className="text-xs font-semibold alf-text-brand hover:underline cursor-pointer"
                  >
                    {lang === 'om' ? '← Gara Unka Galmeetti Deebi’i' : '← Back to Registration Form'}
                  </button>
                )}
                {registrationInvite && (
                  <div className="rounded-lg border alf-badge-gold px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold alf-text-primary">
                      {lang === 'om' ? 'Afeerraa Galmee' : 'Member Invite'}
                    </span>
                    <span className="font-mono-tabular text-[11px] font-semibold alf-text-gold">
                      {registrationInvite.inviteId}
                    </span>
                    {(registrationInvite.defaultPledgeETB || registrationInvite.defaultCategory) && (
                      <div className="w-full flex flex-wrap items-center gap-2 pt-1.5 border-t border-amber-400/25 text-[11px] alf-text-secondary">
                        {registrationInvite.defaultPledgeETB && (
                          <span className="font-mono-tabular">
                            {lang === 'om'
                              ? `Waadaa Ji'aa: ${registrationInvite.defaultPledgeETB.toLocaleString()} ETB`
                              : `Monthly Pledge: ${registrationInvite.defaultPledgeETB.toLocaleString()} ETB`}
                          </span>
                        )}
                        {registrationInvite.defaultCategory && (
                          <span>· {t.memberCategories[registrationInvite.defaultCategory]}</span>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Primary OAuth Button (Standard International Pattern) */}
            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => void handleGoogleSignIn()}
                disabled={busy}
                className={`w-full h-11 flex items-center justify-center gap-2.5 rounded-lg px-4 text-sm font-semibold transition-colors disabled:opacity-60 cursor-pointer ${
                  isRegFlow
                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs'
                    : 'border alf-border alf-surface hover:bg-slate-50 dark:hover:bg-slate-800/70 alf-text-primary'
                }`}
              >
                {googleLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                ) : (
                  <span className={isRegFlow ? 'bg-white rounded-full p-0.5 flex items-center justify-center' : 'flex items-center justify-center'}>
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="#4285F4"
                        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                      />
                    </svg>
                  </span>
                )}
                <span>
                  {isRegFlow
                    ? lang === 'om'
                      ? "Google'n Itti Fufi Fi Galmaa'i"
                      : 'Continue with Google to Register'
                    : t.auth.continueWithGoogle}
                </span>
              </button>

            {/* Show one-click Telegram button ONLY when running inside Telegram WebApp */}
            {detectedTelegram && (
              <button
                type="button"
                onClick={() => void handleAutoTelegramQuickConnect()}
                disabled={busy}
                className="w-full h-10 flex items-center justify-center gap-2 rounded-lg bg-sky-600 hover:bg-sky-700 px-4 text-sm font-medium text-white transition-colors disabled:opacity-60 cursor-pointer"
              >
                <Send className="w-4 h-4 shrink-0" />
                <span>
                  {lang === 'om'
                    ? `${detectedTelegram.displayHandle} tiin itti fufi`
                    : `Continue as ${detectedTelegram.displayHandle}`}
                </span>
              </button>
            )}
          </div>

          <div className="relative flex items-center">
            <div className="flex-grow border-t alf-border" />
            <span className="mx-3 shrink-0 text-[11px] font-medium uppercase tracking-wider alf-text-muted">
              {t.auth.orDivider}
            </span>
            <div className="flex-grow border-t alf-border" />
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300 leading-relaxed"
            >
              {error}
            </div>
          )}

          {infoMessage && (
            <div
              role="status"
              className="rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-300 flex items-start gap-2 leading-relaxed"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{infoMessage}</span>
            </div>
          )}

          {/* Standard Email & Password Form */}
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
            {mode === 'signup' && (
              <div>
                <label
                  htmlFor="auth-fullname"
                  className="block text-xs font-medium alf-text-secondary mb-1"
                >
                  {t.auth.fullNameLabel}
                </label>
                <input
                  id="auth-fullname"
                  type="text"
                  required
                  maxLength={SCHEMA_LIMITS.MEMBER_FULL_NAME}
                  autoComplete="name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder={t.auth.fullNamePlaceholder}
                  disabled={busy}
                  className="w-full h-10 rounded-lg border alf-border alf-surface px-3 text-sm alf-text-primary placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#203B5B]/40 focus:border-[#203B5B]"
                />
              </div>
            )}

            <div>
              <label
                htmlFor="auth-email"
                className="block text-xs font-medium alf-text-secondary mb-1"
              >
                {t.auth.standardEmailLabel}
              </label>
              <input
                id="auth-email"
                type={mode === 'signup' ? 'email' : 'text'}
                inputMode="email"
                required
                autoComplete={mode === 'signup' ? 'email' : 'username'}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={t.auth.standardEmailPlaceholder}
                disabled={busy}
                className="w-full h-10 rounded-lg border alf-border alf-surface px-3 text-sm alf-text-primary placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#203B5B]/40 focus:border-[#203B5B]"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label
                  htmlFor="auth-password"
                  className="block text-xs font-medium alf-text-secondary"
                >
                  {t.auth.passwordLabel}
                </label>
                {mode === 'signin' && (
                  <button
                    type="button"
                    onClick={() => void handleForgotPassword()}
                    disabled={busy}
                    className="text-xs font-medium alf-text-brand hover:underline disabled:opacity-60 cursor-pointer"
                  >
                    {resetLoading ? t.auth.sendingReset : t.auth.forgotPassword}
                  </button>
                )}
              </div>
              <div className="relative">
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={t.auth.passwordPlaceholder}
                  disabled={busy}
                  className="w-full h-10 rounded-lg border alf-border alf-surface pl-3 pr-10 text-sm alf-text-primary placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#203B5B]/40 focus:border-[#203B5B]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? t.auth.hidePassword : t.auth.showPassword}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 alf-text-muted hover:opacity-80 cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full h-10 flex items-center justify-center gap-2 rounded-lg alf-btn-primary px-4 text-sm font-semibold transition-colors disabled:opacity-60 cursor-pointer"
            >
              {loading && <Loader2 className="w-4 h-4 animate-spin shrink-0" />}
              <span>
                {isRegFlow
                  ? lang === 'om'
                    ? 'Itti Fufi Gara Unka Galmee'
                    : 'Continue to Registration Form'
                  : mode === 'signin'
                  ? t.auth.signInBtn
                  : t.auth.standardSignUpBtn}
              </span>
            </button>
          </form>

          {/* Clean single-line mode toggle */}
          <p className="text-center text-xs alf-text-muted pt-1">
            {mode === 'signin' ? t.auth.noAccountPrompt : t.auth.haveAccountPrompt}{' '}
            <button
              type="button"
              onClick={() => switchMode(mode === 'signin' ? 'signup' : 'signin')}
              disabled={busy}
              className="font-semibold alf-text-brand hover:underline cursor-pointer"
            >
              {mode === 'signin' ? t.auth.standardSignUpBtn : t.auth.signInBtn}
            </button>
          </p>
          </div>
        </div>

        {/* Quiet secondary public access links below the card (hidden during direct registration link flow) */}
        {!isRegFlow && (onOpenPayPortal || onOpenPublicPortal) && (
          <div className="mt-5 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs font-medium alf-text-secondary">
            {onOpenPayPortal && (
              <button
                type="button"
                onClick={onOpenPayPortal}
                className="inline-flex items-center gap-1.5 hover:alf-text-primary hover:underline cursor-pointer whitespace-nowrap"
              >
                <Landmark className="w-3.5 h-3.5 alf-text-gold shrink-0" />
                <span>{t.cbePay.navButton}</span>
              </button>
            )}
            {onOpenPublicPortal && (
              <button
                type="button"
                onClick={onOpenPublicPortal}
                className="inline-flex items-center gap-1.5 hover:alf-text-primary hover:underline cursor-pointer whitespace-nowrap"
              >
                <IdCard className="w-3.5 h-3.5 alf-text-brand shrink-0" />
                <span>{t.workbench.publicPortalBtn}</span>
              </button>
            )}
          </div>
        )}
      </main>

      <footer className="w-full max-w-5xl mx-auto px-5 py-4 text-center text-[11px] alf-text-muted">
        {t.centerDefaultName} · {t.auth.securityNote}
      </footer>
    </div>
  );
};
