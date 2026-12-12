import {
  nextRetryAt,
  PULL_ORDER,
  pullAll,
  pushOutbox,
  readInstallId,
  reconcileLocal,
  retryParked,
} from '@muslim-give/local-db';
import { useEffect, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { useGuest } from '../auth/GuestProvider';
import { dataSignal } from '../data/data-signal';
import { outboxSignal } from '../data/outbox-signal';
import { useDatabase } from '../data/DatabaseProvider';
import { useSyncPaused } from '../data/sync-pause';
import { createNetworkTrigger, startChangeWatch } from '../lib/change-watch';
import {
  createFirestorePull,
  createFirestorePush,
  firestoreCode,
  prepareUser,
} from '../lib/firestore-port';
import { CRASH_RETRY_MS, createSyncRunner, nextRetryMs, retryDelayMs } from '../lib/sync-runner';
import { logger } from '../observability/logger';
import { watchNetwork } from '../platform/network';
import { randomUnit } from '../platform/random';
import { readSystemInstant, readSystemMillis } from '../platform/system-clock';
import { schedule } from '../platform/timer';
import { createFirestoreAccess, createFirestoreWatch } from './firestore-native';

/**
 * Syncs once a guest account exists (spec 8.3 to 8.5): at start, when the app returns to the
 * foreground, 2 seconds after a change, when a back-off ends, when the network comes back, and when
 * a live listener reports a change from another phone. It renders nothing and
 * never blocks a screen. Failures are logged by code only (spec 13).
 */
export function SyncProvider({ children }: { readonly children: ReactNode }): React.JSX.Element {
  const db = useDatabase();
  const guest = useGuest();
  const paused = useSyncPaused();
  const uid = guest.status === 'guest' && !paused ? guest.uid : null;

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
    const pull = createFirestorePull(access);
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
        const pushed = await pushOutbox(db, push, { now: readSystemInstant, random: randomUnit });
        if (pushed.parked > 0) logger.error('sync.rejected', { code: 'sync.rejected' });
        const pulled = await pullAll(db, pull, { wallMillis: readSystemMillis });
        if (pulled.invalid > 0)
          logger.error('sync.invalid_remote', { code: 'sync.invalid_remote' });
        if (pulled.applied > 0) dataSignal.emit();
        const repaired = reconcileLocal(db, readSystemInstant(), readSystemMillis());
        if (!repaired.ok) logger.error('sync.reconcile_failed', { code: repaired.error.code });
        return {
          retryInMs: nextRetryMs(
            retryDelayMs(nextRetryAt(db), readSystemMillis()),
            pulled.retryLater,
          ),
        };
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
    const stopNetwork = watchNetwork(
      createNetworkTrigger(() => {
        runner.request('network');
      }),
    );
    // Attach before the first sync: whatever changed earlier, that sync reads; whatever changes
    // from now on, a listener reports (spec 8.4).
    const stopWatch = startChangeWatch(
      createFirestoreWatch(uid),
      PULL_ORDER,
      () => {
        runner.request('remote');
      },
      (error) => {
        logger.error('sync.watch_failed', { code: firestoreCode(error) });
      },
    );
    runner.request('start');
    return () => {
      stopWatch();
      stopNetwork();
      subscription.remove();
      unsubscribe();
      runner.stop();
    };
  }, [db, uid]);

  return <>{children}</>;
}
