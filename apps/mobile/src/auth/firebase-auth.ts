import {
  EmailAuthProvider,
  getAuth,
  GoogleAuthProvider,
  linkWithCredential,
  linkWithPopup,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInAnonymously,
  signInWithCredential,
  signInWithPopup,
  signInWithEmailAndPassword,
  signOut,
} from '@react-native-firebase/auth';
import { Platform } from 'react-native';
import { accountMethod, type AccountMethod, type AccountPort } from '../lib/account';
import type { AuthPort } from '../lib/guest-session';
import type { SignInPort } from '../lib/sign-in';
import { appleBrowserProvider, readAppleCredential } from '../platform/apple-sign-in';
import { passAppleCodeToServer } from '../platform/apple-token';
import { readGoogleIdToken } from '../platform/google-sign-in';

/**
 * Firebase Authentication behind the app's own small interface (spec 9.1). The native SDK keeps
 * the signed-in user between launches, so `currentUid` is how the app finds its guest again.
 */
export const firebaseAuthPort: AuthPort = {
  currentUid: () => getAuth().currentUser?.uid ?? null,
  signOut: () => signOut(getAuth()),
  signInAnonymously: async () => {
    const credential = await signInAnonymously(getAuth());
    return credential.user.uid;
  },
};

/** Linking an email to the guest account (spec 9.3, 9.4): the same user ID, so no record moves. */
export const firebaseAccountPort: AccountPort = {
  linkEmail: async (email, password) => {
    const user = getAuth().currentUser;
    if (user === null) throw new Error('auth.no_user');
    await linkWithCredential(user, EmailAuthProvider.credential(email, password));
  },
  sendVerification: async () => {
    const user = getAuth().currentUser;
    if (user === null) throw new Error('auth.no_user');
    await sendEmailVerification(user);
  },
  linkGoogle: async () => {
    const user = getAuth().currentUser;
    if (user === null) throw new Error('auth.no_user');
    await linkWithCredential(user, GoogleAuthProvider.credential(await readGoogleIdToken()));
  },
  // iOS uses the system sheet and a credential; Android lets Firebase run its own Apple flow.
  linkApple: async () => {
    const user = getAuth().currentUser;
    if (user === null) throw new Error('auth.no_user');
    if (Platform.OS === 'ios') {
      const { credential, code } = await readAppleCredential();
      await linkWithCredential(user, credential);
      await passAppleCodeToServer(code, false);
    } else {
      await linkWithPopup(user, appleBrowserProvider());
    }
  },
};

/** Signing in to an account made on another phone, and the password reset email (spec 9.4, 9.5). */
export const firebaseSignInPort: SignInPort = {
  signIn: async (email, password) => {
    const credential = await signInWithEmailAndPassword(getAuth(), email, password);
    return credential.user.uid;
  },
  signOut: () => signOut(getAuth()),
  sendReset: (email) => sendPasswordResetEmail(getAuth(), email),
  signInWithGoogle: async () => {
    const credential = GoogleAuthProvider.credential(await readGoogleIdToken());
    return (await signInWithCredential(getAuth(), credential)).user.uid;
  },
  signInWithApple: async () => {
    if (Platform.OS !== 'ios') {
      return (await signInWithPopup(getAuth(), appleBrowserProvider())).user.uid;
    }
    const { credential, code } = await readAppleCredential();
    const signedIn = await signInWithCredential(getAuth(), credential);
    await passAppleCodeToServer(code, false);
    return signedIn.user.uid;
  },
};

/**
 * The anonymous user's own ID token, refreshed so it is valid for a full hour (spec 9.5 step 1).
 * Null when the current user is not an anonymous guest.
 */
export async function readGuestToken(): Promise<string | null> {
  const user = getAuth().currentUser;
  if (user?.isAnonymous !== true) return null;
  return user.getIdToken(true);
}

/** The signed-in user's ID token, for calling a Cloud Function. */
export async function readCallerToken(): Promise<string> {
  const user = getAuth().currentUser;
  if (user === null) throw new Error('auth.no_user');
  return user.getIdToken();
}

/** A newly issued ID token, so its `auth_time` reflects a re-authentication just done. */
export async function readFreshCallerToken(): Promise<string> {
  const user = getAuth().currentUser;
  if (user === null) throw new Error('auth.no_user');
  return user.getIdToken(true);
}

export interface AccountInfo {
  /** A sign-in method has been linked: the user is no longer an anonymous guest. */
  readonly linked: boolean;
  readonly email: string | null;
  /** How the person signs in, which decides how deleting the account is confirmed. */
  readonly method: AccountMethod | null;
}

export function readAccountInfo(): AccountInfo {
  const user = getAuth().currentUser;
  return {
    linked: user !== null && !user.isAnonymous,
    email: user?.email ?? null,
    method:
      user === null ? null : accountMethod(user.providerData.map((entry) => entry.providerId)),
  };
}

/** True when a Firebase user exists; a local-only guest has none. */
export const hasFirebaseUser = (): boolean => getAuth().currentUser !== null;

/** Proves the signed-in person knows their password, so a stolen unlocked phone cannot delete it. */
export async function reauthenticateWithPassword(password: string): Promise<void> {
  const user = getAuth().currentUser;
  const email = user?.email ?? null;
  if (user === null || email === null) throw new Error('auth.no_user');
  await reauthenticateWithCredential(user, EmailAuthProvider.credential(email, password));
}

/** Proves the signed-in person owns the Google account, by choosing it again (spec 9.7). */
export async function reauthenticateWithGoogle(): Promise<void> {
  const user = getAuth().currentUser;
  if (user === null) throw new Error('auth.no_user');
  await reauthenticateWithCredential(
    user,
    GoogleAuthProvider.credential(await readGoogleIdToken()),
  );
}

/** Proves the signed-in person owns the Apple ID, by choosing it again (spec 9.7). */
export async function reauthenticateWithApple(): Promise<void> {
  const user = getAuth().currentUser;
  if (user === null) throw new Error('auth.no_user');
  if (Platform.OS === 'ios') {
    const { credential, code } = await readAppleCredential();
    await reauthenticateWithCredential(user, credential);
    // The fresh code lets the server revoke Apple's token; no account is deleted without it.
    await passAppleCodeToServer(code, true);
  } else {
    await reauthenticateWithPopup(user, appleBrowserProvider());
  }
}

/** Asks Firebase to refresh the user. Rejects with an `auth/` code when the user was deleted (spec 9.6). */
export async function validateCurrentUser(): Promise<void> {
  const user = getAuth().currentUser;
  if (user === null) throw new Error('auth.no_user');
  await user.reload();
}
