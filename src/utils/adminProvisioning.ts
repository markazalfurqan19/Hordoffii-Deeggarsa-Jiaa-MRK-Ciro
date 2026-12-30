import { deleteApp, initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  sendEmailVerification,
  sendPasswordResetEmail,
  signOut,
  updateProfile,
} from 'firebase/auth';
import { doc, getFirestore, setDoc } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { auth } from '../firebase';
import { SCHEMA_LIMITS } from '../types';
import {
  emailToProfileUsername,
  isSyntheticUsernameEmail,
  validateEmailAddress,
} from './authUsername';

export interface ProvisionAdminAuthResult {
  status: 'created' | 'already_exists';
  uid?: string;
  emailVerificationSent?: boolean;
}

function secureRandomSuffix(): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0] % 1_000_000;
}

function getFirebaseErrorCode(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err) {
    return String((err as { code?: unknown }).code || '');
  }
  return '';
}

/**
 * Provisions a real Firebase Auth user via a temporary secondary Firebase app instance
 * so the currently logged-in Owner session is never interrupted or signed out.
 * Never persists the plaintext password anywhere.
 */
export async function provisionAdminAuthAccount(params: {
  authEmail: string;
  password: string;
  displayName?: string;
  profileUsername: string;
}): Promise<ProvisionAdminAuthResult> {
  const { authEmail, password, displayName, profileUsername } = params;
  const isRealEmail = !isSyntheticUsernameEmail(authEmail);
  const appName = `admin-provisioner-${Date.now()}-${secureRandomSuffix()}`;
  const secondaryApp = initializeApp(firebaseConfig, appName);
  const secondaryAuth = getAuth(secondaryApp);
  const secondaryDb = getFirestore(secondaryApp, firebaseConfig.firestoreDatabaseId);

  try {
    const cred = await createUserWithEmailAndPassword(secondaryAuth, authEmail, password);
    const cleanName = (displayName || profileUsername || 'Admin')
      .trim()
      .slice(0, SCHEMA_LIMITS.MEMBER_FULL_NAME);

    try {
      await updateProfile(cred.user, { displayName: cleanName });
    } catch {
      // Non-fatal; Auth account is already created
    }

    const now = new Date().toISOString();
    const safeUsername = emailToProfileUsername(profileUsername, cred.user.uid);
    const profileDoc: Record<string, string> = {
      username: safeUsername,
      displayName: cleanName,
      authMethod: isRealEmail ? 'email' : 'password',
      accountType: 'organization',
      createdAt: now,
      updatedAt: now,
    };
    if (isRealEmail) {
      profileDoc.email = authEmail.slice(0, 120);
    }

    try {
      await setDoc(doc(secondaryDb, 'users', cred.user.uid), profileDoc);
    } catch {
      // Non-fatal; Auth account and admins role doc remain authoritative
    }

    let emailVerificationSent = false;
    if (isRealEmail) {
      try {
        await sendEmailVerification(cred.user);
        emailVerificationSent = true;
      } catch {
        emailVerificationSent = false;
      }
    }

    return {
      status: 'created',
      uid: cred.user.uid,
      emailVerificationSent,
    };
  } catch (err) {
    const code = getFirebaseErrorCode(err);
    if (code === 'auth/email-already-in-use') {
      return { status: 'already_exists' };
    }
    throw err;
  } finally {
    try {
      await signOut(secondaryAuth);
    } catch {
      // ignore sign-out cleanup error
    }
    try {
      await deleteApp(secondaryApp);
    } catch {
      // ignore deleteApp cleanup error
    }
  }
}

export async function sendAdminPasswordResetEmail(email: string): Promise<void> {
  const check = validateEmailAddress(email);
  if (!check.valid) {
    throw new Error('Password reset is only available for real email accounts.');
  }
  await sendPasswordResetEmail(auth, check.normalized);
}
