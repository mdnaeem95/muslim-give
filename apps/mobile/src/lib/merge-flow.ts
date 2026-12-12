import { codeOf } from './account';
import type { CopyKey } from './log-view';

/** The numbers the merge screen shows for one side (spec 9.5 step 3). */
export interface SideCounts {
  readonly donations: number;
  readonly recurringRules: number;
  readonly eidPlans: number;
  readonly receipts: number;
}

export type MergeChoiceName = 'keep_account' | 'keep_phone' | 'combine';

export type MergeFailure = 'offline' | 'merge_failed' | 'cancel_failed';

const FAILURE_COPY: Readonly<Record<MergeFailure, CopyKey>> = {
  offline: 'account.fail.offline',
  merge_failed: 'merge.fail.apply',
  cancel_failed: 'merge.fail.cancel',
};

export const mergeFailureKey = (failure: MergeFailure): CopyKey => FAILURE_COPY[failure];

export const MERGE_EVENTS = [
  'merge.stage_failed',
  'merge.apply_failed',
  'merge.cancel_failed',
  'merge.guest_delete_failed',
] as const;

/** What the merge reports when something fails, by code only (spec 13). */
export type MergeEvent = (typeof MERGE_EVENTS)[number];

/**
 * What the merge needs from the database, Firebase and the app, so the flow is tested without
 * them. `S` is the account's records held in memory while the person chooses.
 */
export interface MergeDeps<S> {
  /** Reads every record of the signed-in account without touching the phone's tables. */
  readonly stage: () => Promise<
    | { readonly status: 'ok'; readonly staged: S }
    | { readonly status: 'transient'; readonly code: string }
  >;
  /** Forgets the guest's pull positions, so closing the app mid-merge cannot skip records. */
  readonly begin: () => void;
  readonly phoneCounts: () => SideCounts;
  readonly accountCounts: (staged: S) => SideCounts;
  /** Applies the choice in one database transaction; false when it was undone. */
  readonly apply: (choice: MergeChoiceName, staged: S) => boolean;
  /** How many groups of likely duplicate donations the phone now holds. */
  readonly duplicateGroups: () => number;
  /** Queues every record on the phone for upload (spec 9.5 step 6). */
  readonly requeueAll: () => void;
  readonly signOut: () => Promise<void>;
  readonly signInAnonymously: () => Promise<string>;
  /** Tells the app which user it syncs as. */
  readonly adopt: (uid: string) => void;
  readonly resumeSync: () => void;
  /** Asks the server to delete the old guest user and its data (the `deleteGuest` function). */
  readonly deleteGuest: (guestToken: string) => Promise<void>;
  readonly report: (event: MergeEvent, code: string) => void;
}

export type StartResult<S> =
  | {
      readonly status: 'ready';
      readonly staged: S;
      readonly phone: SideCounts;
      readonly account: SideCounts;
    }
  | { readonly status: 'failed'; readonly failure: 'offline' };

/** Spec 9.5 steps 2 and 3: stage the account's records, then show both sides' counts. */
export async function startMerge<S>(deps: MergeDeps<S>): Promise<StartResult<S>> {
  deps.begin();
  const result = await deps.stage();
  if (result.status === 'transient') {
    deps.report('merge.stage_failed', result.code);
    return { status: 'failed', failure: 'offline' };
  }
  return {
    status: 'ready',
    staged: result.staged,
    phone: deps.phoneCounts(),
    account: deps.accountCounts(result.staged),
  };
}

/**
 * Spec 9.5 step 5: the old anonymous user is no longer needed, so the server deletes it. The
 * person never waits for it and a failure changes nothing for them: the guest is then removed
 * by the retention sweep.
 */
export async function retireGuest<S>(deps: MergeDeps<S>, guestToken: string | null): Promise<void> {
  if (guestToken === null) return;
  try {
    await deps.deleteGuest(guestToken);
  } catch (error: unknown) {
    deps.report('merge.guest_delete_failed', codeOf(error));
  }
}

export type ChooseResult =
  | { readonly status: 'done'; readonly duplicateGroups: number }
  | { readonly status: 'failed'; readonly failure: 'merge_failed' };

/** Spec 9.5 steps 4: apply the choice, then sync as the account. */
export function chooseMerge<S>(
  deps: MergeDeps<S>,
  choice: MergeChoiceName,
  staged: S,
  accountUid: string,
  guestToken: string | null,
): ChooseResult {
  if (!deps.apply(choice, staged)) {
    deps.report('merge.apply_failed', 'merge.failed');
    return { status: 'failed', failure: 'merge_failed' };
  }
  deps.adopt(accountUid);
  deps.resumeSync();
  void retireGuest(deps, guestToken);
  return { status: 'done', duplicateGroups: deps.duplicateGroups() };
}

export type CancelResult =
  | { readonly status: 'cancelled' }
  | { readonly status: 'failed'; readonly failure: 'cancel_failed' };

/**
 * Spec 9.5 step 6: sign out of the account, sign in as a new guest, and queue every record on
 * the phone for upload. Nothing on the phone changed, so nothing else is undone. If the
 * connection fails the person stays on the screen and can try again.
 */
export async function cancelMerge<S>(
  deps: MergeDeps<S>,
  guestToken: string | null,
): Promise<CancelResult> {
  try {
    await deps.signOut();
    const uid = await deps.signInAnonymously();
    deps.requeueAll();
    deps.adopt(uid);
    deps.resumeSync();
    void retireGuest(deps, guestToken);
    return { status: 'cancelled' };
  } catch (error: unknown) {
    deps.report('merge.cancel_failed', codeOf(error));
    return { status: 'failed', failure: 'cancel_failed' };
  }
}
