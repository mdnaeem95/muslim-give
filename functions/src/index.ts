import { createHash } from 'node:crypto';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { logger } from 'firebase-functions';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { handleDeleteGuest, isUserNotFound, type DeleteGuestPorts } from './delete-guest.js';

initializeApp();

/** Spec 12.1: every function runs in Singapore, next to the data. */
const REGION = 'asia-southeast1';

const ports: DeleteGuestPorts = {
  verifyToken: async (token) => {
    const decoded = await getAuth().verifyIdToken(token, true);
    return { uid: decoded.uid, provider: decoded.firebase.sign_in_provider };
  },
  deleteData: async (uid) => {
    await getFirestore().recursiveDelete(getFirestore().doc(`users/${uid}`));
    await getStorage()
      .bucket()
      .deleteFiles({ prefix: `users/${uid}/`, force: true });
  },
  deleteUser: async (uid) => {
    try {
      await getAuth().deleteUser(uid);
    } catch (error: unknown) {
      if (!isUserNotFound(error)) throw error;
    }
  },
  hash: (uid) => createHash('sha256').update(uid).digest('hex').slice(0, 16),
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
