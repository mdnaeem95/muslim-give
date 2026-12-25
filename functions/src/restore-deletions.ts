import { createHash } from 'node:crypto';

/** One way of the user's ID that the logs use: the first 16 characters of its SHA-256 (spec 13). */
export function hashUid(uid: string): string {
  return createHash('sha256').update(uid).digest('hex').slice(0, 16);
}

/** Firebase Auth looks up at most this many users in one call. */
export const AUTH_LOOKUP_BATCH = 100;

/**
 * More than this share of the restored accounts being gone means something is wrong (the wrong
 * project, or an Auth lookup that did not work), not that many people deleted themselves, so the
 * script stops unless it is told to go on.
 */
export const MAX_DELETE_SHARE = 0.5;

/** Splits a list into pieces of at most `size`. */
export function chunk<T>(items: readonly T[], size: number): T[][] {
  const pieces: T[][] = [];
  for (let start = 0; start < items.length; start += size) {
    pieces.push(items.slice(start, start + size));
  }
  return pieces;
}

export interface RepeatDeletionsOptions {
  readonly project: string;
  /** The restored database, never `(default)`. */
  readonly database: string;
  /** False reports what would be deleted and deletes nothing. */
  readonly apply: boolean;
  /** Goes on although more than {@link MAX_DELETE_SHARE} of the restored accounts are gone. */
  readonly allowMany: boolean;
}

export type ParsedArguments =
  | { readonly ok: true; readonly options: RepeatDeletionsOptions }
  | { readonly ok: false; readonly message: string };

export const USAGE =
  'Usage: node lib/repeat-deletions-cli.js --project PROJECT_ID --database RESTORED_DATABASE [--apply] [--allow-many]';

const FLAGS_WITH_A_VALUE = ['--project', '--database'] as const;
const FLAGS_ALONE = ['--apply', '--allow-many'] as const;

/**
 * Reads the command line. The restored database must be named, and it can never be the live
 * `(default)` database: this script deletes, and it only ever runs on a restored copy.
 */
export function parseArguments(argv: readonly string[]): ParsedArguments {
  const values = new Map<string, string>();
  const alone = new Set<string>();
  let waitingFor: string | undefined;
  for (const token of argv) {
    if (waitingFor !== undefined) {
      if (token.startsWith('--'))
        return { ok: false, message: `${waitingFor} needs a value. ${USAGE}` };
      values.set(waitingFor, token);
      waitingFor = undefined;
    } else if ((FLAGS_ALONE as readonly string[]).includes(token)) {
      alone.add(token);
    } else if ((FLAGS_WITH_A_VALUE as readonly string[]).includes(token)) {
      waitingFor = token;
    } else {
      return { ok: false, message: `Unknown argument ${token}. ${USAGE}` };
    }
  }
  if (waitingFor !== undefined)
    return { ok: false, message: `${waitingFor} needs a value. ${USAGE}` };
  const project = values.get('--project');
  const database = values.get('--database');
  if (project === undefined || database === undefined) {
    return { ok: false, message: `--project and --database are both needed. ${USAGE}` };
  }
  if (database === '(default)' || database === 'default') {
    return {
      ok: false,
      message: 'This never runs on the live (default) database, only on a restored copy.',
    };
  }
  return {
    ok: true,
    options: {
      project,
      database,
      apply: alone.has('--apply'),
      allowMany: alone.has('--allow-many'),
    },
  };
}

export type RefusalReason = 'nothing-restored' | 'no-accounts-found' | 'too-many';

export type RepeatPlan =
  | { readonly ok: true; readonly toDelete: readonly string[]; readonly kept: number }
  | { readonly ok: false; readonly reason: RefusalReason };

/**
 * Decides which restored users to remove: those whose Auth account no longer exists (deleted by
 * the person, or removed by `retentionSweep`). It refuses, rather than guesses, when the
 * numbers look wrong.
 */
export function planDeletions(
  restored: readonly string[],
  existing: ReadonlySet<string>,
  allowMany: boolean,
): RepeatPlan {
  if (restored.length === 0) return { ok: false, reason: 'nothing-restored' };
  if (existing.size === 0) return { ok: false, reason: 'no-accounts-found' };
  const toDelete = restored.filter((uid) => !existing.has(uid));
  if (!allowMany && toDelete.length / restored.length > MAX_DELETE_SHARE) {
    return { ok: false, reason: 'too-many' };
  }
  return { ok: true, toDelete, kept: restored.length - toDelete.length };
}

/** What the script needs from Firebase, so the rules are tested without it. */
export interface RepeatDeletionsPorts {
  /** Every user ID that has a document, or only records beneath one, in the restored database. */
  readonly listRestoredUids: () => Promise<string[]>;
  /** Of up to {@link AUTH_LOOKUP_BATCH} user IDs, the ones that still have an Auth account. */
  readonly findExisting: (uids: string[]) => Promise<string[]>;
  /** Deletes a user's documents and everything beneath them in the restored database. */
  readonly deleteRestored: (uid: string) => Promise<void>;
  readonly report: (line: string) => void;
}

export interface RepeatOutcome {
  readonly refused: RefusalReason | null;
  readonly planned: number;
  readonly deleted: number;
  readonly failed: number;
}

const REFUSALS: Record<RefusalReason, string> = {
  'nothing-restored':
    'REFUSED: the restored database has no users. Check the database name; nothing was changed.',
  'no-accounts-found':
    'REFUSED: Firebase Auth found none of the restored users. Check the project and your access; nothing was changed.',
  'too-many':
    'REFUSED: more than half of the restored users have no account. That is more likely a wrong project or a failed lookup than real deletions. If it is right, run again with --allow-many. Nothing was changed.',
};

const PROGRESS_EVERY = 25;

/**
 * After a restore (docs/runbooks/restore-and-drill.md): removes the restored records of every
 * person whose account was deleted since the backup, so the law and the privacy policy stay
 * true. Run it on the restored database before anything is moved back into the live one. It
 * prints only counts and one-way hashed IDs, the same hashes the deleteAccount log lines carry.
 * Without `apply` it only reports. It is safe to run again: a second run finds nothing to do.
 */
export async function repeatDeletions(
  ports: RepeatDeletionsPorts,
  options: RepeatDeletionsOptions,
): Promise<RepeatOutcome> {
  ports.report(
    `Project ${options.project}, restored database ${options.database}, ${options.apply ? 'APPLY' : 'dry run (nothing is deleted)'}`,
  );
  const restored = await ports.listRestoredUids();
  const existing = new Set<string>();
  for (const batch of chunk(restored, AUTH_LOOKUP_BATCH)) {
    for (const uid of await ports.findExisting(batch)) existing.add(uid);
  }
  const plan = planDeletions(restored, existing, options.allowMany);
  if (!plan.ok) {
    ports.report(REFUSALS[plan.reason]);
    return { refused: plan.reason, planned: 0, deleted: 0, failed: 0 };
  }
  ports.report(
    `Restored users: ${String(restored.length)}. With an account: ${String(plan.kept)}. Without one (to delete): ${String(plan.toDelete.length)}.`,
  );
  for (const uid of plan.toDelete) ports.report(`  to delete: ${hashUid(uid)}`);
  if (!options.apply) {
    ports.report('Dry run only. Run again with --apply to delete them.');
    return { refused: null, planned: plan.toDelete.length, deleted: 0, failed: 0 };
  }
  let deleted = 0;
  let failed = 0;
  for (const uid of plan.toDelete) {
    try {
      await ports.deleteRestored(uid);
      deleted += 1;
    } catch {
      failed += 1;
      ports.report(`  FAILED: ${hashUid(uid)}`);
    }
    if ((deleted + failed) % PROGRESS_EVERY === 0) {
      ports.report(`  ${String(deleted + failed)} of ${String(plan.toDelete.length)} done`);
    }
  }
  ports.report(
    `Deleted ${String(deleted)}, failed ${String(failed)}. ${failed === 0 ? 'Run it again with no --apply: it should find nothing to delete.' : 'Run it again with --apply to retry the failures.'}`,
  );
  return { refused: null, planned: plan.toDelete.length, deleted, failed };
}
