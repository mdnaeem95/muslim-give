import { compareHlc, err, ok, type AppError, type Hlc, type Result } from '@muslim-give/domain';
import { resetForAccount } from './account-switch.js';
import { nextHlc, observeHlc } from './device.js';
import type { SqlExecutor } from './executor.js';
import { enqueue } from './outbox.js';
import { payloadFields, uploadPayload } from './payload.js';
import { requeueReceiptUploads } from './receipt-queue.js';
import { text, whole } from './row.js';
import {
  applyPage,
  PULL_ORDER,
  PULL_PAGE_SIZE,
  type PullPort,
  type RemoteDoc,
} from './sync-pull.js';

/** The account's records, held in memory while the person chooses (spec 9.5 step 2). */
export interface StagedAccount {
  /** One entry per synced table, parents first (the pull order). */
  readonly tables: readonly { readonly table: string; readonly docs: readonly RemoteDoc[] }[];
}

export type StageResult =
  | { readonly status: 'ok'; readonly staged: StagedAccount }
  | { readonly status: 'transient'; readonly code: string };

/**
 * Reads every document of the account the person just signed in to, without touching the live
 * tables. If the app is closed now, nothing on the phone has changed.
 */
export async function stageAccount(port: PullPort): Promise<StageResult> {
  const tables: { readonly table: string; readonly docs: readonly RemoteDoc[] }[] = [];
  for (const table of PULL_ORDER) {
    const all: RemoteDoc[] = [];
    let after: { readonly serverMillis: number; readonly docId: string } | null = null;
    for (;;) {
      const page = await port.fetchPage(table, { sinceMillis: null, after }, PULL_PAGE_SIZE);
      if (page.status === 'transient') return { status: 'transient', code: page.code };
      all.push(...page.docs);
      for (const doc of page.docs) after = { serverMillis: doc.serverMillis, docId: doc.docId };
      if (page.docs.length < PULL_PAGE_SIZE) break;
    }
    tables.push({ table, docs: all });
  }
  return { status: 'ok', staged: { tables } };
}

/** What the merge screen shows for each side (spec 9.5 step 3). */
export interface MergeCounts {
  readonly donations: number;
  readonly recurringRules: number;
  readonly eidPlans: number;
  readonly receipts: number;
}

export function localCounts(db: SqlExecutor): MergeCounts {
  const count = (table: string): number =>
    db
      .all(`select count(*) as n from ${table} where deleted = 0`)
      .reduce((sum, row) => sum + whole(row.n), 0);
  return {
    donations: count('donations'),
    recurringRules: count('recurring_rules'),
    eidPlans: count('eid_plans'),
    receipts: count('receipts'),
  };
}

export function stagedCounts(staged: StagedAccount): MergeCounts {
  const count = (name: string): number =>
    staged.tables
      .filter(({ table }) => table === name)
      .reduce(
        (sum, { docs }) => sum + docs.filter((doc) => doc.fields._deleted === false).length,
        0,
      );
  return {
    donations: count('donations'),
    recurringRules: count('recurring_rules'),
    eidPlans: count('eid_plans'),
    receipts: count('receipts'),
  };
}

export type MergeChoice = 'keep_account' | 'keep_phone' | 'combine';

/**
 * Queues every local row for upload with its own clock, as it stands (spec 9.5 steps 4 and 6),
 * and puts every receipt file back in the upload queue: the files made under the old guest user
 * are deleted with it, and the account's own folder starts empty.
 */
export function requeueAll(db: SqlExecutor): void {
  db.transaction(() => {
    requeueReceiptUploads(db);
    for (const table of PULL_ORDER) {
      for (const raw of db.all(`select * from ${table}`)) {
        const hlc = text(raw.hlc) as Hlc;
        const deleted = whole(raw.deleted) === 1;
        enqueue(db, {
          collection: table,
          recordId: text(raw.id),
          op: deleted ? 'delete' : 'upsert',
          hlc,
          payload: uploadPayload(payloadFields(raw), hlc, deleted),
        });
      }
    }
  });
}

const CHUNK = 400;

/** The synced tables that hold records, not the three one-row settings tables. */
const RECORD_TABLES = PULL_ORDER.filter(
  (table) => table !== 'profile' && table !== 'budget' && table !== 'prompt_state',
);

/** Applies staged documents with the ordinary newer-clock-wins rule (spec 8.4). */
function applyStaged(
  db: SqlExecutor,
  staged: StagedAccount,
  wallMillis: number,
  only: (table: string, doc: RemoteDoc) => boolean,
): void {
  for (const { table, docs: all } of staged.tables) {
    const docs = all.filter((doc) => only(table, doc));
    for (let start = 0; start < docs.length; start += CHUNK) {
      applyPage(db, table, docs.slice(start, start + CHUNK), { wallMillis: () => wallMillis });
    }
  }
}

/**
 * Forgets the guest user's pull positions, so that if the app is closed before a choice is made,
 * the next sync as the account reads everything again instead of skipping records.
 */
export function beginMerge(db: SqlExecutor): void {
  db.run('delete from sync_state');
}

/**
 * Spec 9.5 step 4: applies the chosen option in one transaction. The account's own settings win
 * in "keep account" and "combine" (the phone's copies get the oldest clock first); the phone's win
 * in "keep phone", where the account's other records are kept only as tombstones, so support can
 * restore them. Everything that must reach the account is queued for upload.
 */
export function applyMerge(
  db: SqlExecutor,
  choice: MergeChoice,
  staged: StagedAccount,
  wallMillis: number,
): Result<void, AppError> {
  try {
    return db.transaction(() => mergeInTransaction(db, choice, staged, wallMillis));
  } catch {
    // The pull engine throws for a clock or value it cannot store; the transaction is undone.
    return err({ code: 'merge.failed' });
  }
}

function mergeInTransaction(
  db: SqlExecutor,
  choice: MergeChoice,
  staged: StagedAccount,
  wallMillis: number,
): Result<void, AppError> {
  if (choice === 'keep_phone') return keepPhone(db, staged, wallMillis);
  const reset = resetForAccount(db);
  if (!reset.ok) return reset;
  if (choice === 'keep_account') {
    for (const table of [...RECORD_TABLES].reverse()) db.run(`delete from ${table}`);
  }
  applyStaged(db, staged, wallMillis, () => true);
  if (choice === 'combine') requeueAll(db);
  return ok(undefined);
}

function newestClock(staged: StagedAccount): Hlc | null {
  let newest: Hlc | null = null;
  for (const { docs } of staged.tables) {
    for (const doc of docs) {
      const clock = doc.fields._hlc;
      if (typeof clock !== 'string') continue;
      if (newest === null || compareHlc(clock as Hlc, newest) === 1) newest = clock as Hlc;
    }
  }
  return newest;
}

function keepPhone(
  db: SqlExecutor,
  staged: StagedAccount,
  wallMillis: number,
): Result<void, AppError> {
  db.run('delete from outbox');
  db.run('delete from sync_state');
  const remoteOnly = new Set<string>();
  for (const { table, docs } of staged.tables) {
    const held = new Set<string>(db.all(`select id from ${table}`).map((row) => text(row.id)));
    for (const doc of docs) {
      if (!held.has(doc.docId)) remoteOnly.add(`${table}/${doc.docId}`);
    }
  }
  applyStaged(db, staged, wallMillis, (table, doc) => remoteOnly.has(`${table}/${doc.docId}`));
  // The phone's copies must beat every account copy, including those not applied above.
  const newest = newestClock(staged);
  if (newest !== null) {
    const observed = observeHlc(db, newest, wallMillis);
    if (!observed.ok) return observed;
  }
  for (const table of PULL_ORDER) {
    for (const row of db.all(`select id from ${table}`)) {
      const id = text(row.id);
      const hlc = nextHlc(db, wallMillis);
      if (!hlc.ok) return hlc;
      const flag = remoteOnly.has(`${table}/${id}`) ? ', deleted = 1' : '';
      db.run(`update ${table} set hlc = ?${flag} where id = ?`, [hlc.value, id]);
    }
  }
  requeueAll(db);
  return ok(undefined);
}

/** Groups of live donations with the same date, amount, currency and recipient (spec 9.5). */
export function likelyDuplicates(db: SqlExecutor): readonly (readonly string[])[] {
  const groups = new Map<string, string[]>();
  for (const row of db.all(
    `select id, date, amount_minor, currency, coalesce(recipient_name, '') as recipient
     from donations where deleted = 0 order by id`,
  )) {
    const key = JSON.stringify([row.date, row.amount_minor, row.currency, row.recipient]);
    const members = groups.get(key) ?? [];
    members.push(text(row.id));
    groups.set(key, members);
  }
  return [...groups.values()].filter((members) => members.length > 1);
}
