import {
  GoogleSignin,
  isErrorWithCode,
  isSuccessResponse,
  statusCodes,
} from '@react-native-google-signin/google-signin';
import Constants from 'expo-constants';
import { GOOGLE_CANCELLED, GOOGLE_UNAVAILABLE } from '../lib/account';
import { googleWebClientId } from '../lib/google-config';

const WEB_CLIENT_ID = googleWebClientId(Constants.expoConfig?.extra);

/** False in an environment with no Web client ID yet: no Google button is shown there. */
export const googleAvailable = WEB_CLIENT_ID !== null;

let configured = false;

/** An error that carries only a code: the app logs codes, never what Google said (spec 13). */
const withCode = (code: string): Error => Object.assign(new Error(code), { code });

/** The app's own code for whatever went wrong, so a closed sheet and a missing Play Services differ. */
function toFailure(error: unknown): Error {
  const code = isErrorWithCode(error) ? error.code : 'auth/google-failed';
  if (code === statusCodes.SIGN_IN_CANCELLED) return withCode(GOOGLE_CANCELLED);
  if (code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) return withCode(GOOGLE_UNAVAILABLE);
  return withCode(code.startsWith('auth/') ? code : `auth/google-${code}`);
}

async function showSheet(webClientId: string): ReturnType<typeof GoogleSignin.signIn> {
  try {
    if (!configured) {
      GoogleSignin.configure({ webClientId });
      configured = true;
    }
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    return await GoogleSignin.signIn();
  } catch (error: unknown) {
    throw toFailure(error);
  }
}

/**
 * Shows the Google account sheet (Credential Manager on Android, the Google Sign-In SDK on iOS)
 * and returns the signed-in account's ID token, for Firebase to turn into a credential. Rejects
 * with an error whose `code` is `auth/google-cancelled` when the sheet is closed, and
 * `auth/google-unavailable` when this phone cannot show it. The Google session is dropped again
 * straight away: Firebase holds the sign-in, and the next time the sheet offers the accounts.
 */
export async function readGoogleIdToken(): Promise<string> {
  if (WEB_CLIENT_ID === null) throw withCode(GOOGLE_UNAVAILABLE);
  const response = await showSheet(WEB_CLIENT_ID);
  if (!isSuccessResponse(response)) throw withCode(GOOGLE_CANCELLED);
  const { idToken } = response.data;
  if (idToken === null) throw withCode('auth/google-no-token');
  await GoogleSignin.signOut().catch(() => undefined);
  return idToken;
}
