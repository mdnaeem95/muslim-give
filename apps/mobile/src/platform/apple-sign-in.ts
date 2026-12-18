import { OAuthProvider, type signInWithPopup } from '@react-native-firebase/auth';
import * as AppleAuthentication from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';
import Constants from 'expo-constants';
import { APPLE_CANCELLED } from '../lib/account';
import { appleSignInEnabled } from '../lib/apple-config';

/** False in an environment where Sign in with Apple is not set up: no Apple button is shown there. */
export const appleAvailable = appleSignInEnabled(Constants.expoConfig?.extra);

/** An error that carries only a code: the app logs codes, never what Apple said (spec 13). */
const withCode = (code: string): Error => Object.assign(new Error(code), { code });

const hex = (bytes: Uint8Array): string =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');

/** What the `...WithPopup` calls take: React Native Firebase's `AuthProvider` type. */
type PopupProvider = Parameters<typeof signInWithPopup>[1];

/**
 * The Firebase provider for Apple (spec 9.4). On Android, Firebase runs the whole sign-in itself in
 * a browser tab (`signInWithPopup`, `linkWithPopup`, `reauthenticateWithPopup`), using the Services
 * ID and key set up in the Firebase console. Only the email is asked for, never the name. The
 * `OAuthProvider` class is what those calls read at run time, but its type does not match their
 * `AuthProvider` parameter (React Native Firebase's own examples cast it), so it is cast here, once.
 */
export function appleBrowserProvider(): PopupProvider {
  const provider = new OAuthProvider('apple.com');
  provider.addScope('email');
  return provider as unknown as PopupProvider;
}

/** What the Apple sheet gives: a Firebase credential, and the one-time code for the server. */
export interface AppleSheetResult {
  readonly credential: ReturnType<OAuthProvider['credential']>;
  /** Spec 12.2: the server swaps it for a token it can revoke when the account is deleted. */
  readonly code: string | null;
}

/**
 * iOS only: shows the system Sign in with Apple sheet and returns a Firebase credential for it,
 * with the authorisation code Apple issued. Apple is given the SHA-256 of a random nonce and
 * Firebase the nonce itself, so a stolen identity token cannot be replayed. Rejects with an error
 * whose `code` is `auth/apple-cancelled` when the sheet is closed.
 */
export async function readAppleCredential(): Promise<AppleSheetResult> {
  const rawNonce = hex(Crypto.getRandomBytes(32));
  const nonce = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, rawNonce);
  let identityToken: string | null;
  let code: string | null;
  try {
    ({ identityToken, authorizationCode: code } = await AppleAuthentication.signInAsync({
      requestedScopes: [AppleAuthentication.AppleAuthenticationScope.EMAIL],
      nonce,
    }));
  } catch (error: unknown) {
    const failure =
      typeof error === 'object' && error !== null && 'code' in error
        ? (error as { readonly code: unknown }).code
        : undefined;
    throw withCode(failure === 'ERR_REQUEST_CANCELED' ? APPLE_CANCELLED : 'auth/apple-failed');
  }
  if (identityToken === null) throw withCode('auth/apple-no-token');
  return {
    credential: new OAuthProvider('apple.com').credential({ idToken: identityToken, rawNonce }),
    code,
  };
}
