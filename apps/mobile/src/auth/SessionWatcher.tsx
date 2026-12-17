import { restartAsNewUser, wipeForDelete } from '@muslim-give/local-db';
import { useEffect, useRef } from 'react';
import { Alert as NativeAlert, AppState } from 'react-native';
import { dataSignal } from '../data/data-signal';
import { HOME_COUNTRY, HOME_CURRENCY, useDatabase } from '../data/DatabaseProvider';
import { syncPause } from '../data/sync-pause';
import { t } from '../i18n';
import { checkSession, type SessionOutcome } from '../lib/session-check';
import { logger } from '../observability/logger';
import { newId } from '../platform/random';
import { removeAllReceiptFiles } from '../platform/receipt-wipe';
import { readSystemInstant, readSystemMillis } from '../platform/system-clock';
import { useToast } from '../ui/Toast';
import { useAccount } from './AccountProvider';
import {
  firebaseSignInPort,
  hasFirebaseUser,
  readAccountInfo,
  validateCurrentUser,
} from './firebase-auth';
import { useGuest, useStartNewGuest } from './GuestProvider';

/** The shortest time between two checks, so a busy foreground does not ask Firebase each time. */
const CHECK_GAP_MS = 10 * 60 * 1000;

/** What the person is told after a check that changed something. */
const NOTICE: Partial<
  Record<SessionOutcome, 'session.guest_restarted' | 'session.cleared' | 'session.failed'>
> = {
  guest_restarted: 'session.guest_restarted',
  account_cleared: 'session.cleared',
  failed: 'session.failed',
};

/**
 * Spec 9.6: when the app opens or returns, and a user exists, checks that the user still exists on
 * the server. A removed guest is signed in again with every record queued to upload; a deleted
 * account is cleared only after the person confirms. It renders nothing.
 */
export function SessionWatcher(): null {
  const db = useDatabase();
  const guest = useGuest();
  const startNewGuest = useStartNewGuest();
  const toast = useToast();
  const { refresh } = useAccount();
  const busy = useRef(false);
  const declined = useRef(false);
  const lastCheck = useRef(0);
  const signedIn = guest.status === 'guest';

  useEffect(() => {
    if (!signedIn) return undefined;
    const check = (): void => {
      const now = readSystemMillis();
      if (busy.current || declined.current || now - lastCheck.current < CHECK_GAP_MS) return;
      busy.current = true;
      lastCheck.current = now;
      checkSession({
        hasUser: hasFirebaseUser,
        validate: validateCurrentUser,
        isGuest: () => !readAccountInfo().linked,
        confirmClear: () =>
          new Promise<boolean>((resolve) => {
            NativeAlert.alert(
              t('session.clear.title'),
              t('session.clear.body'),
              [
                {
                  text: t('session.clear.cancel'),
                  style: 'cancel',
                  onPress: () => {
                    resolve(false);
                  },
                },
                {
                  text: t('session.clear.confirm'),
                  style: 'destructive',
                  onPress: () => {
                    resolve(true);
                  },
                },
              ],
              {
                cancelable: true,
                onDismiss: () => {
                  resolve(false);
                },
              },
            );
          }),
        pauseSync: syncPause.pause,
        resumeSync: syncPause.resume,
        signOut: () => firebaseSignInPort.signOut(),
        requeue: () => {
          try {
            restartAsNewUser(db);
            return true;
          } catch (failure: unknown) {
            logger.failure('session.requeue_failed', failure);
            return false;
          }
        },
        wipe: () => {
          const wallMillis = readSystemMillis();
          const wiped = wipeForDelete(db, {
            installId: newId(wallMillis),
            now: readSystemInstant(),
            wallMillis,
            homeCountryCode: HOME_COUNTRY,
            homeCurrency: HOME_CURRENCY,
          });
          return wiped.ok && removeAllReceiptFiles();
        },
        startNewGuest,
        report: (event, code) => {
          logger.error(event, { code });
        },
      })
        .then((outcome) => {
          if (outcome === 'account_kept') declined.current = true;
          const notice = NOTICE[outcome];
          if (notice !== undefined) toast(t(notice), outcome === 'failed' ? 'over' : undefined);
          if (outcome === 'guest_restarted' || outcome === 'account_cleared') {
            refresh();
            dataSignal.emit();
          }
        })
        .catch((failure: unknown) => {
          logger.failure('session.check_failed', failure);
        })
        .finally(() => {
          busy.current = false;
        });
    };
    check();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') check();
    });
    return () => {
      subscription.remove();
    };
  }, [db, refresh, signedIn, startNewGuest, toast]);

  return null;
}
