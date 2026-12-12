import {
  applyMerge,
  localCounts,
  likelyDuplicates,
  requeueAll,
  stageAccount,
  stagedCounts,
  type StagedAccount,
  beginMerge,
} from '@muslim-give/local-db';
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { dataSignal } from '../data/data-signal';
import { useDatabase } from '../data/DatabaseProvider';
import { syncPause } from '../data/sync-pause';
import {
  cancelMerge,
  chooseMerge,
  startMerge,
  type CancelResult,
  type ChooseResult,
  type MergeChoiceName,
  type MergeDeps,
  type SideCounts,
} from '../lib/merge-flow';
import { createFirestorePull } from '../lib/firestore-port';
import { logger } from '../observability/logger';
import { deleteGuestOnServer } from '../platform/delete-guest';
import { readSystemMillis } from '../platform/system-clock';
import { createFirestoreAccess } from '../sync/firestore-native';
import { useAccount } from './AccountProvider';
import { firebaseAuthPort, firebaseSignInPort } from './firebase-auth';
import { useAdoptUser } from './GuestProvider';

/** Where the merge screen is (spec 9.5): reading the account, ready to choose, or unable to read. */
export type MergeSession =
  | { readonly status: 'idle' }
  | { readonly status: 'loading'; readonly uid: string }
  | { readonly status: 'error'; readonly uid: string }
  | {
      readonly status: 'ready';
      readonly uid: string;
      readonly phone: SideCounts;
      readonly account: SideCounts;
    };

interface MergeApi {
  readonly session: MergeSession;
  /** The old guest's ID token, kept for `deleteGuest` once the choice is made or cancelled. */
  readonly guestToken: string | null;
  /** The person signed in to an account while this phone has records: read the account's records. */
  readonly begin: (uid: string, guestToken: string | null) => Promise<void>;
  readonly choose: (choice: MergeChoiceName) => ChooseResult;
  readonly cancel: () => Promise<CancelResult>;
}

const MergeContext = createContext<MergeApi | null>(null);

/**
 * The merge flow (spec 9.5). The account's records wait in memory, never in the phone's tables,
 * until the person chooses; closing the app in between leaves the phone exactly as it was.
 */
export function MergeProvider({ children }: { readonly children: ReactNode }): React.JSX.Element {
  const db = useDatabase();
  const adopt = useAdoptUser();
  const account = useAccount();
  const [session, setSession] = useState<MergeSession>({ status: 'idle' });
  const [staged, setStaged] = useState<StagedAccount | null>(null);
  const [guestToken, setGuestToken] = useState<string | null>(null);

  const depsFor = useCallback(
    (uid: string): MergeDeps<StagedAccount> => ({
      stage: () => stageAccount(createFirestorePull(createFirestoreAccess(uid))),
      begin: () => {
        beginMerge(db);
      },
      phoneCounts: () => localCounts(db),
      accountCounts: stagedCounts,
      apply: (choice, records) => {
        const result = applyMerge(db, choice, records, readSystemMillis());
        return result.ok;
      },
      duplicateGroups: () => likelyDuplicates(db).length,
      requeueAll: () => {
        requeueAll(db);
      },
      signOut: () => firebaseSignInPort.signOut(),
      signInAnonymously: () => firebaseAuthPort.signInAnonymously(),
      adopt,
      resumeSync: syncPause.resume,
      deleteGuest: deleteGuestOnServer,
      report: (event, code) => {
        logger.error(event, { code });
      },
    }),
    [adopt, db],
  );

  const begin = useCallback(
    async (uid: string, token: string | null): Promise<void> => {
      setGuestToken(token);
      setSession({ status: 'loading', uid });
      const result = await startMerge(depsFor(uid));
      if (result.status === 'failed') {
        setSession({ status: 'error', uid });
        return;
      }
      setStaged(result.staged);
      setSession({ status: 'ready', uid, phone: result.phone, account: result.account });
    },
    [depsFor],
  );

  const finish = useCallback((): void => {
    setStaged(null);
    setGuestToken(null);
    setSession({ status: 'idle' });
    account.refresh();
    dataSignal.emit();
  }, [account]);

  const choose = useCallback(
    (choice: MergeChoiceName): ChooseResult => {
      if (session.status !== 'ready' || staged === null) {
        return { status: 'failed', failure: 'merge_failed' };
      }
      const result = chooseMerge(depsFor(session.uid), choice, staged, session.uid, guestToken);
      if (result.status === 'done') finish();
      return result;
    },
    [depsFor, finish, guestToken, session, staged],
  );

  const cancel = useCallback(async (): Promise<CancelResult> => {
    const uid = session.status === 'idle' ? '' : session.uid;
    const result = await cancelMerge(depsFor(uid), guestToken);
    if (result.status === 'cancelled') finish();
    return result;
  }, [depsFor, finish, guestToken, session]);

  const api = useMemo(
    () => ({ session, guestToken, begin, choose, cancel }),
    [session, guestToken, begin, choose, cancel],
  );
  return <MergeContext.Provider value={api}>{children}</MergeContext.Provider>;
}

export function useMerge(): MergeApi {
  const api = useContext(MergeContext);
  if (api === null) throw new Error('merge.missing_provider');
  return api;
}
