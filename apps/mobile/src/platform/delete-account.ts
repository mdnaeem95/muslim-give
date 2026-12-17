import { getApp } from '@react-native-firebase/app';
import { readFreshCallerToken } from '../auth/firebase-auth';
import { callDeleteAccount } from '../lib/functions-call';
import { readAppCheckToken } from './app-check';

/** Asks the server to delete this account and everything under it (spec 9.7). */
export function deleteAccountOnServer(): Promise<void> {
  return callDeleteAccount({
    fetch: (url, init) => fetch(url, init),
    projectId: getApp().options.projectId,
    idToken: readFreshCallerToken,
    appCheckToken: readAppCheckToken,
  });
}
