import { createHash } from 'node:crypto';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, Timestamp, getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { logger } from 'firebase-functions';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { onObjectFinalized } from 'firebase-functions/v2/storage';
import { handleDeleteAccount, type DeleteAccountPorts } from './delete-account.js';
import { checkReceipt, userQuotaBytes, type ReceiptPorts } from './receipt-check.js';
import { handleDeleteGuest, isUserNotFound, type DeleteGuestPorts } from './delete-guest.js';
import {
  GUEST_DAYS,
  TOMBSTONE_DAYS,
  parseMillis,
  retentionDays,
  runRetentionSweep,
  type RetentionPorts,
} from './retention-sweep.js';
import { nowMillis, nowSeconds } from './system-clock.js';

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
  quotaBytes: userQuotaBytes(process.env.RECEIPT_QUOTA_BYTES),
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
  flag: async (uid, receiptId, reason) => {
    await getFirestore()
      .doc(`users/${uid}/receiptRejections/${receiptId}`)
      .set({ reason, at: FieldValue.serverTimestamp() });
  },
  clearFlag: async (uid, receiptId) => {
    await getFirestore().doc(`users/${uid}/receiptRejections/${receiptId}`).delete();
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

const retentionPorts: RetentionPorts = {
  listUsers: async (pageToken) => {
    const page = await getAuth().listUsers(1000, pageToken);
    return {
      users: page.users.map((user) => ({
        uid: user.uid,
        anonymous: user.providerData.length === 0,
        createdAt: parseMillis(user.metadata.creationTime),
        signedInAt: parseMillis(user.metadata.lastSignInTime),
        refreshedAt: parseMillis(user.metadata.lastRefreshTime ?? null),
      })),
      next: page.pageToken,
    };
  },
  lastSeenMillis: async (uid) => {
    const snapshot = await getFirestore().doc(`users/${uid}`).get();
    const value: unknown = snapshot.get('lastSeenAt');
    return typeof value === 'string' ? parseMillis(value) : null;
  },
  deleteData: baseSteps.deleteData,
  deleteUser: baseSteps.deleteUser,
  oldTombstones: async (collection, cutoffMillis, limit) => {
    const found = await getFirestore()
      .collectionGroup(collection)
      .where('_deleted', '==', true)
      .where('_serverUpdatedAt', '<', Timestamp.fromMillis(cutoffMillis))
      .select()
      .limit(limit)
      .get();
    return found.docs.map((document) => document.ref.path);
  },
  deleteDocs: async (paths) => {
    const batch = getFirestore().batch();
    for (const path of paths) batch.delete(getFirestore().doc(path));
    await batch.commit();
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
 * Spec 12.2, D-23: every day at 03:00 Singapore time, removes guests with no activity for a year
 * and purges tombstones older than 90 days. `RETENTION_GUEST_DAYS` and `RETENTION_TOMBSTONE_DAYS`
 * exist only so staging can try the job quickly; production has no such settings. A failed step
 * makes the run fail, which the failed-job alert (spec 17) picks up.
 */
export const retentionSweep = onSchedule(
  {
    region: REGION,
    schedule: 'every day 03:00',
    timeZone: 'Asia/Singapore',
    timeoutSeconds: 540,
    retryCount: 0,
  },
  async () => {
    const result = await runRetentionSweep(retentionPorts, nowMillis(), {
      guestDays: retentionDays(process.env.RETENTION_GUEST_DAYS, GUEST_DAYS),
      tombstoneDays: retentionDays(process.env.RETENTION_TOMBSTONE_DAYS, TOMBSTONE_DAYS),
    });
    if (result.failures > 0) {
      throw new Error(`retentionSweep: ${String(result.failures)} step(s) failed`);
    }
  },
);
