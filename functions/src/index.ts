import { createHash } from 'node:crypto';
import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import {
  FieldValue,
  Timestamp,
  getFirestore,
  type DocumentReference,
} from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { logger } from 'firebase-functions';
import { defineSecret, projectID } from 'firebase-functions/params';
import { HttpsError, onCall, onRequest } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { onObjectFinalized } from 'firebase-functions/v2/storage';
import { exchangeCode, revokeRefreshToken } from './apple-api.js';
import { handleAppleCallback } from './apple-callback.js';
import { buildClientSecret, verifyAppleJwt } from './apple-jwt.js';
import { appleKeyStore } from './apple-keys.js';
import { handleAppleNotification, type NotificationPorts } from './apple-notifications.js';
import {
  handleStoreAppleToken,
  revokeStoredAppleToken,
  type AppleClient,
  type RevokePorts,
  type StoreTokenPorts,
} from './apple-token.js';
import { handleDeleteAccount, type DeleteAccountPorts } from './delete-account.js';
import { checkReceipt, userQuotaBytes, type ReceiptPorts } from './receipt-check.js';
import { handleDeleteGuest, isUserNotFound, type DeleteGuestPorts } from './delete-guest.js';
import type { HttpFetch } from './http.js';
import { createKms } from './kms.js';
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

/** The app's URL scheme (`scheme` in `apps/mobile/app.config.ts`). */
const APP_SCHEME = 'muslimgive';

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

const http: HttpFetch = (url, init) => fetch(url, init);

/** The Sign in with Apple key (the `.p8` text), kept in Secret Manager (docs/firebase-setup.md, section 15). */
const appleKey = defineSecret('APPLE_SIGN_IN_KEY');

/** The Apple identifiers of this project, set in `functions/.env.<project>`; none of them is secret. */
function appleSettings(): {
  readonly teamId: string;
  readonly keyId: string;
  readonly appId: string;
  readonly servicesId: string;
} {
  const { APPLE_TEAM_ID, APPLE_KEY_ID, APPLE_APP_ID, APPLE_SERVICES_ID } = process.env;
  if (
    APPLE_TEAM_ID === undefined ||
    APPLE_KEY_ID === undefined ||
    APPLE_APP_ID === undefined ||
    APPLE_SERVICES_ID === undefined
  ) {
    throw new Error('apple.not_configured');
  }
  return {
    teamId: APPLE_TEAM_ID,
    keyId: APPLE_KEY_ID,
    appId: APPLE_APP_ID,
    servicesId: APPLE_SERVICES_ID,
  };
}

/** iOS codes are issued to the app's bundle ID; Android's browser sign-in uses the Services ID. */
const appleClientId = (client: AppleClient): string =>
  client === 'web' ? appleSettings().servicesId : appleSettings().appId;

const appleClientSecret = (clientId: string): string =>
  buildClientSecret(
    { teamId: appleSettings().teamId, keyId: appleSettings().keyId, clientId },
    appleKey.value(),
    nowSeconds(),
  );

/** Spec 12.1, 12.2: the key that encrypts Apple refresh tokens, in Singapore with everything else. */
const kms = (): ReturnType<typeof createKms> =>
  createKms({
    keyName: `projects/${projectID.value()}/locations/${REGION}/keyRings/apple-tokens/cryptoKeys/refresh-token`,
    accessToken: async () => (await applicationDefault().getAccessToken()).access_token,
    http,
  });

/** Spec 12.3: stored Apple tokens live outside `users/{uid}`, and no client rule reads them. */
const appleTokenDoc = (uid: string): DocumentReference => getFirestore().doc(`appleTokens/${uid}`);

const storeTokenPorts: StoreTokenPorts = {
  appleSubject: async (uid) => {
    const user = await getAuth().getUser(uid);
    return user.providerData.find((info) => info.providerId === 'apple.com')?.uid ?? null;
  },
  exchange: (code, client) => {
    const clientId = appleClientId(client);
    return exchangeCode(http, { clientId, clientSecret: appleClientSecret(clientId), code });
  },
  save: async (uid, refreshToken, client) => {
    const ciphertext = await kms().encrypt(refreshToken, uid);
    await appleTokenDoc(uid).set({
      ciphertext,
      clientId: appleClientId(client),
      updatedAt: FieldValue.serverTimestamp(),
    });
  },
  hash: baseSteps.hash,
  audit: (entry) => {
    logger.info('audit', { ...entry });
  },
};

const revokePorts: RevokePorts = {
  load: async (uid) => {
    const snapshot = await appleTokenDoc(uid).get();
    const ciphertext: unknown = snapshot.get('ciphertext');
    const clientId: unknown = snapshot.get('clientId');
    return typeof ciphertext === 'string' && typeof clientId === 'string'
      ? { ciphertext, clientId }
      : null;
  },
  decrypt: (stored, uid) => kms().decrypt(stored.ciphertext, uid),
  revoke: (clientId, token) =>
    revokeRefreshToken(http, { clientId, clientSecret: appleClientSecret(clientId), token }),
  remove: async (uid) => {
    await appleTokenDoc(uid).delete();
  },
};

const accountPorts: DeleteAccountPorts = {
  revokeApple: (uid) => revokeStoredAppleToken(revokePorts, uid),
  ...baseSteps,
  audit: (entry) => {
    logger.info('audit', { ...entry });
  },
};

const appleKeys = appleKeyStore(http, nowMillis);

const notificationPorts: NotificationPorts = {
  verify: (jwt) => {
    const { appId, servicesId } = appleSettings();
    return verifyAppleJwt(jwt, {
      keyFor: appleKeys,
      audiences: [appId, servicesId],
      nowSeconds: nowSeconds(),
    });
  },
  uidForSubject: async (subject) => {
    try {
      return (await getAuth().getUserByProviderUid('apple.com', subject)).uid;
    } catch (error: unknown) {
      if (isUserNotFound(error)) return null;
      throw error;
    }
  },
  remove: revokePorts.remove,
  hash: baseSteps.hash,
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
export const deleteAccount = onCall(
  { region: REGION, enforceAppCheck: false, secrets: [appleKey] },
  async (request) => {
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
  },
);

/**
 * Spec 12.2: the app sends the one-time code from the Sign in with Apple sheet so the server can
 * keep the means to revoke the person's authorisation when the account is deleted. The app is the
 * only caller, so App Check is enforced wherever the rest are.
 */
export const storeAppleToken = onCall(
  {
    region: REGION,
    enforceAppCheck: process.env.ENFORCE_APP_CHECK !== 'false',
    secrets: [appleKey],
  },
  async (request) => {
    const outcome = await handleStoreAppleToken(
      storeTokenPorts,
      request.auth?.uid ?? null,
      request.data,
    );
    if (!outcome.ok) throw new HttpsError(outcome.failure, outcome.failure);
    return { stored: true };
  },
);

/**
 * Spec 12.2: Apple's server-to-server notifications (the person withdrew the app's access, or
 * deleted their Apple ID). Anyone can post here, so a call is acted on only if it carries a token
 * signed by Apple for one of our clients. The address is entered in the Apple Developer portal.
 */
export const appleServerNotifications = onRequest({ region: REGION }, async (request, response) => {
  if (request.method !== 'POST') {
    response.status(405).send();
    return;
  }
  const status = await handleAppleNotification(notificationPorts, request.body);
  response.status(status).send();
});

/**
 * Spec 9.4: where Apple's browser sign-in (Android) returns to. It is the return URL on the
 * Services ID. Apple posts here, and the person's browser tab is sent on to the app.
 */
export const appleAuthCallback = onRequest({ region: REGION }, (request, response) => {
  const { APPLE_ANDROID_PACKAGE: androidPackage } = process.env;
  if (request.method !== 'POST' || androidPackage === undefined) {
    response.status(405).send();
    return;
  }
  const outcome = handleAppleCallback(request.body, { androidPackage, scheme: APP_SCHEME });
  if (outcome.status === 400) {
    response.status(400).send();
    return;
  }
  response.redirect(302, outcome.location);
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
