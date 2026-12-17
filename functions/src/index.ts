import { createHash } from 'node:crypto';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { logger } from 'firebase-functions';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { onObjectFinalized } from 'firebase-functions/v2/storage';
import { handleDeleteAccount, type DeleteAccountPorts } from './delete-account.js';
import { checkReceipt, type ReceiptPorts } from './receipt-check.js';
import { handleDeleteGuest, isUserNotFound, type DeleteGuestPorts } from './delete-guest.js';
import { nowSeconds } from './system-clock.js';

initializeApp();

/** Spec 12.1: every function runs in Singapore, next to the data. */
const REGION = 'asia-southeast1';

const baseSteps = {
  deleteData: async (uid: string): Promise<void> => {
    await getFirestore().recursiveDelete(getFirestore().doc(`users/${uid}`));
    await getStorage()
      .bucket()
      .deleteFiles({ prefix: `users/${uid}/`, force: true });
  },
  deleteUser: async (uid: string): Promise<void> => {
    try {
      await getAuth().deleteUser(uid);
    } catch (error: unknown) {
      if (!isUserNotFound(error)) throw error;
    }
  },
  hash: (uid: string): string => createHash('sha256').update(uid).digest('hex').slice(0, 16),
};

const ports: DeleteGuestPorts = {
  verifyToken: async (token) => {
    const decoded = await getAuth().verifyIdToken(token, true);
    return { uid: decoded.uid, provider: decoded.firebase.sign_in_provider };
  },
  ...baseSteps,
  audit: (entry) => {
    logger.info('audit', { ...entry });
  },
};

const accountPorts: DeleteAccountPorts = {
  // Sign in with Apple is not built yet, so no token is stored and there is nothing to revoke.
  // `storeAppleToken` and the real revocation arrive with Apple sign-in (spec 12.2).
  revokeApple: () => Promise.resolve(),
  ...baseSteps,
  audit: (entry) => {
    logger.info('audit', { ...entry });
  },
};

const receiptPorts: ReceiptPorts = {
  readHead: async (name, count) => {
    const [bytes] = await getStorage()
      .bucket()
      .file(name)
      .download({ start: 0, end: count - 1 });
    return new Uint8Array(bytes);
  },
  usedBytes: async (uid) => {
    const [files] = await getStorage()
      .bucket()
      .getFiles({ prefix: `users/${uid}/receipts/` });
    return files.reduce((total, file) => total + Number(file.metadata.size ?? 0), 0);
  },
  deleteFile: async (name) => {
    await getStorage().bucket().file(name).delete({ ignoreNotFound: true });
  },
  hash: baseSteps.hash,
  audit: (entry) => {
    logger.info('audit', { ...entry });
  },
};

/**
 * App Check is enforced unless the deploy sets `ENFORCE_APP_CHECK=false` (staging only, until the
 * app sends App Check tokens). Production always enforces it (spec 12.2, threat T11).
 */
export const deleteGuest = onCall(
  { region: REGION, enforceAppCheck: process.env.ENFORCE_APP_CHECK !== 'false' },
  async (request) => {
    const outcome = await handleDeleteGuest(ports, request.auth?.uid ?? null, request.data);
    if (!outcome.ok) throw new HttpsError(outcome.failure, outcome.failure);
    return { deleted: true };
  },
);

/**
 * Spec 9.7: the caller deletes their own account. App Check is not enforced here, because the web
 * deletion page cannot attest. A token the app does send is still verified (`request.app`), and
 * `handleDeleteAccount` requires it for guests wherever App Check is enforced, so a linked account
 * is protected by the five-minute password sign-in and a guest by attestation.
 */
export const deleteAccount = onCall({ region: REGION, enforceAppCheck: false }, async (request) => {
  const { auth } = request;
  const caller =
    auth === undefined
      ? null
      : {
          uid: auth.uid,
          provider: auth.token.firebase.sign_in_provider,
          authTime: auth.token.auth_time,
          attested: request.app !== undefined,
        };
  const guestNeedsAttestation = process.env.ENFORCE_APP_CHECK !== 'false';
  const outcome = await handleDeleteAccount(
    accountPorts,
    caller,
    nowSeconds(),
    guestNeedsAttestation,
  );
  if (!outcome.ok) throw new HttpsError(outcome.failure, outcome.failure);
  return { deleted: true };
});

/** Spec 12.2: every uploaded receipt is checked for size, real file type and the owner's quota. */
export const onReceiptUploaded = onObjectFinalized({ region: REGION }, async (event) => {
  const { name, size, contentType } = event.data;
  await checkReceipt(receiptPorts, { name, size, contentType });
});
