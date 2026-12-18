import { OAuthProvider } from '@react-native-firebase/auth';
import * as AppleAuthentication from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';
import * as WebBrowser from 'expo-web-browser';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { APPLE_CANCELLED } from '../lib/account';
import { appleSignInEnabled } from '../lib/apple-config';
import {
  APPLE_RETURN_URL,
  appleAuthorizeUrl,
  appleWebConfig,
  parseAppleReturn,
} from '../lib/apple-web';

const extra: unknown = Constants.expoConfig?.extra;

/**
 * False in an environment where Sign in with Apple is not set up: no Apple button is shown there.
 * On Android it also needs the browser sign-in's settings (`appleWeb` in the app config).
 */
export const appleAvailable =
  appleSignInEnabled(extra) && (Platform.OS === 'ios' || appleWebConfig(extra) !== null);

/** An error that carries only a code: the app logs codes, never what Apple said (spec 13). */
const withCode = (code: string): Error => Object.assign(new Error(code), { code });

const hex = (bytes: Uint8Array): string =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');

/** What Apple's sign-in gives: a Firebase credential, and the one-time code for the server. */
export interface AppleSheetResult {
  readonly credential: ReturnType<OAuthProvider['credential']>;
  /** Spec 12.2: the server swaps it for a token it can revoke when the account is deleted. */
  readonly code: string | null;
  /** Which Apple client issued the code: the iOS app, or the Services ID in the browser. */
  readonly client: 'app' | 'web';
}

/**
 * iOS: shows the system Sign in with Apple sheet and returns a Firebase credential for it, with
 * the authorisation code Apple issued. Apple is given the SHA-256 of a random nonce and
 * Firebase the nonce itself, so a stolen identity token cannot be replayed. Rejects with an error
 * whose `code` is `auth/apple-cancelled` when the sheet is closed.
 */
async function readNativeApple(): Promise<AppleSheetResult> {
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
    client: 'app',
  };
}

/**
 * Android: opens Apple's sign-in page in a browser tab (spec 9.4). Apple posts its answer to the
 * `appleAuthCallback` function, which sends the person back to the app with the code and token.
 * The credential is made exactly as on iOS, and the code is issued to the Services ID. Closing the
 * tab rejects with `auth/apple-cancelled`.
 */
async function readBrowserApple(): Promise<AppleSheetResult> {
  const web = appleWebConfig(extra);
  if (web === null) throw withCode('auth/apple-unavailable');
  const rawNonce = hex(Crypto.getRandomBytes(32));
  const nonce = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, rawNonce);
  const state = hex(Crypto.getRandomBytes(16));
  let result: WebBrowser.WebBrowserAuthSessionResult;
  try {
    result = await WebBrowser.openAuthSessionAsync(
      appleAuthorizeUrl(web, { state, nonce }),
      APPLE_RETURN_URL,
    );
  } catch {
    throw withCode('auth/apple-failed');
  }
  if (result.type !== 'success') throw withCode(APPLE_CANCELLED);
  const returned = parseAppleReturn(result.url, state);
  if (returned.status === 'cancelled') throw withCode(APPLE_CANCELLED);
  if (returned.status === 'failed') throw withCode('auth/apple-failed');
  return {
    credential: new OAuthProvider('apple.com').credential({
      idToken: returned.idToken,
      rawNonce,
    }),
    code: returned.code,
    client: 'web',
  };
}

/** Shows Apple's sign-in: the system sheet on iOS, a browser tab on Android. */
export function readAppleCredential(): Promise<AppleSheetResult> {
  return Platform.OS === 'ios' ? readNativeApple() : readBrowserApple();
}
