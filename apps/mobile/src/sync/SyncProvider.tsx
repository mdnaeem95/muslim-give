import { nextRetryAt, pushOutbox, readInstallId, retryParked } from '@muslim-give/local-db';
import { useEffect, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { useGuest } from '../auth/GuestProvider';
import { outboxSignal } from '../data/outbox-signal';
import { useDatabase } from '../data/DatabaseProvider';
import { createFirestorePush, prepareUser } from '../lib/firestore-port';
import { CRASH_RETRY_MS, createSyncRunner, retryDelayMs } from '../lib/sync-runner';
import { logger } from '../observability/logger';
import { randomUnit } from '../platform/random';
import { readSystemInstant, readSystemMillis } from '../platform/system-clock';
import { schedule } from '../platform/timer';
import { createFirestoreAccess } from './firestore-native';

/**
 * Uploads the outbox once a guest account exists (spec 8.3, 8.5): at start, when the app returns
 * to the foreground, 2 seconds after a change, and when a back-off ends. It renders nothing and
 * never blocks a screen. Failures are logged by code only (spec 13).
 */
export function SyncProvider({ children }: { readonly children: ReactNode }): React.JSX.Element {
  const db = useDatabase();
  const guest = useGuest();
  const uid = guest.status === 'guest' ? guest.uid : null;

  useEffect(() => {
    if (uid === null) return undefined;
    const installId = readInstallId(db);
    if (installId === null) {
      logger.error('sync.no_device', { code: 'device.missing' });
      return undefined;
    }
    retryParked(db);
    const access = createFirestoreAccess(uid);
    const push = createFirestorePush(access, installId);
    let userReady = false;
    const runner = createSyncRunner({
      sync: async () => {
        if (!userReady) {
          const failure = await prepareUser(access);
          if (failure !== null) {
            logger.error('sync.user_failed', { code: failure });
            return { retryInMs: CRASH_RETRY_MS };
          }
          userReady = true;
        }
        const summary = await pushOutbox(db, push, { now: readSystemInstant, random: randomUnit });
        if (summary.parked > 0) logger.error('sync.rejected', { code: 'sync.rejected' });
        return { retryInMs: retryDelayMs(nextRetryAt(db), readSystemMillis()) };
      },
      schedule,
      report: (event, code) => {
        logger.error(event, { code });
      },
    });
    const unsubscribe = outboxSignal.subscribe(() => {
      runner.request('write');
    });
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') runner.request('foreground');
    });
    runner.request('start');
    return () => {
      subscription.remove();
      unsubscribe();
      runner.stop();
    };
  }, [db, uid]);

  return <>{children}</>;
}
