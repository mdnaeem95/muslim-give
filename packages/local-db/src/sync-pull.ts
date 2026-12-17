import {
  compareHlc,
  PULL_OVERLAP_MS,
  planPull,
  type Hlc,
  type RemoteStamp,
} from '@muslim-give/domain';
import type { SqlExecutor, SqlValue } from './executor.js';
import { observeHlc } from './device.js';
import { columnOf } from './payload.js';
import { text } from './row.js';

/** Spec 8.4: pages of up to 500 documents. */
export const PULL_PAGE_SIZE = 500;

/**
 * The tables that sync, parents before the records that point at them (spec 7.5). The same order
 * is used for every pull, so a record's parent has been pulled by the time the record arrives.
 */
export const PULL_ORDER = [
  'eid_plans',
  'recurring_rules',
  'donations',
  'recurring_occurrences',
  'receipts',
  'eid_people',
  'eid_packet_groups',
  'reminders',
  'profile',
  'budget',
  'prompt_state',
] as const;

/** One document as Firestore holds it. */
export interface RemoteDoc {
  readonly docId: string;
  /** Every field, camelCase, with `_hlc`, `_deleted` and the other underscore fields. */
  readonly fields: Readonly<Record<string, unknown>>;
  /** `_serverUpdatedAt` in milliseconds since 1970. */
  readonly serverMillis: number;
}

/** Where a page starts: after the overlap window, then after the last document already seen. */
export interface PullWindow {
  readonly sinceMillis: number | null;
  readonly after: { readonly serverMillis: number; readonly docId: string } | null;
}

export type PageResult =
  | { readonly status: 'ok'; readonly docs: readonly RemoteDoc[] }
  | { readonly status: 'transient'; readonly code: string };

/** What the pull needs from Firestore, so the engine is tested without it. */
export interface PullPort {
  /** Up to `limit` documents of a table, ordered by server time then document ID. */
  fetchPage(collection: string, window: PullWindow, limit: number): Promise<PageResult>;
}

export interface PullSummary {
  /** Documents written to the local database. */
  readonly applied: number;
  /** Documents the local copy already matched or beat (spec 8.4). */
  readonly ignored: number;
  /** Documents that could not be stored (unreadable clock or a value the database refuses). */
  readonly invalid: number;
  /** A transient failure stopped the pull; the cursors keep what was done. */
  readonly retryLater: boolean;
}

export interface PullContext {
  readonly wallMillis: () => number;
}

const SKIPPED = new Set(['_deviceId', '_schema', '_serverUpdatedAt']);

function readCursor(db: SqlExecutor, collection: string): number | null {
  const [row] = db.all('select cursor from sync_state where collection = ?', [collection]);
  if (row === undefined || row.cursor === null) return null;
  return Number(text(row.cursor));
}

function writeCursor(db: SqlExecutor, collection: string, millis: number): void {
  db.run(
    `insert into sync_state (collection, cursor) values (?, ?)
     on conflict(collection) do update set cursor = excluded.cursor`,
    [collection, String(millis)],
  );
}

/** The value as SQLite stores it: booleans become 0/1; anything that is not a plain value is refused. */
function sqlValue(value: unknown): SqlValue {
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (value === null || typeof value === 'string' || typeof value === 'number') return value;
  throw new Error('pull.bad_value');
}

/** The row for a document: known columns only, so a newer app's extra fields are ignored. */
function rowOf(
  fields: Readonly<Record<string, unknown>>,
  columns: ReadonlySet<string>,
): Map<string, SqlValue> {
  const row = new Map<string, SqlValue>();
  for (const [name, value] of Object.entries(fields)) {
    if (SKIPPED.has(name) || value === undefined) continue;
    const column = name === '_hlc' ? 'hlc' : name === '_deleted' ? 'deleted' : columnOf(name);
    if (columns.has(column)) row.set(column, sqlValue(value));
  }
  if (!row.has('hlc') || !row.has('deleted')) throw new Error('pull.missing_clock');
  return row;
}

function upsert(db: SqlExecutor, table: string, row: ReadonlyMap<string, SqlValue>): void {
  const names = [...row.keys()];
  // `upload_state` is phone-only: a receipt that arrives from the account is in the cloud, and a
  // later copy of a record this phone made must not change what it knows about its own upload.
  const changes = names
    .filter((name) => name !== 'id' && name !== 'upload_state')
    .map((name) => `${name} = excluded.${name}`);
  db.run(
    `insert into ${table} (${names.join(', ')}) values (${names.map(() => '?').join(', ')})
     on conflict(id) do update set ${changes.join(', ')}`,
    [...row.values()],
  );
}

export interface PageOutcome {
  readonly applied: number;
  readonly ignored: number;
  readonly invalid: number;
}

/** Spec 8.4's apply rule for one page, in one transaction with the cursor and the clock. */
export function applyPage(
  db: SqlExecutor,
  table: string,
  docs: readonly RemoteDoc[],
  context: PullContext,
): PageOutcome {
  const columns = new Set(db.all(`pragma table_info(${table})`).map((column) => text(column.name)));
  return db.transaction(() => {
    const stamps: RemoteStamp[] = [];
    const byId = new Map<string, { readonly doc: RemoteDoc; readonly hlc: Hlc }>();
    let invalid = 0;
    for (const doc of docs) {
      const { id, _hlc: hlc } = doc.fields;
      if (typeof id === 'string' && typeof hlc === 'string') {
        stamps.push({ id, hlc });
        byId.set(id, { doc, hlc: hlc as Hlc });
      } else {
        invalid += 1;
      }
    }
    const held = new Map<string, Hlc>();
    for (const row of db.all(
      `select id, hlc from ${table} where id in (${stamps.map(() => '?').join(', ')})`,
      stamps.map((stamp) => stamp.id),
    )) {
      held.set(text(row.id), text(row.hlc) as Hlc);
    }
    const plan = planPull(stamps, held);
    invalid += plan.invalid.length;
    let applied = 0;
    let newest: Hlc | null = null;
    const wanted = new Set(plan.apply);
    for (const [id, entry] of byId) {
      if (!wanted.has(id)) continue;
      try {
        // A document that cannot be stored is undone alone (a savepoint) and counted.
        db.transaction(() => {
          const row = rowOf(entry.doc.fields, columns);
          if (table === 'receipts') row.set('upload_state', 'uploaded');
          upsert(db, table, row);
        });
      } catch {
        invalid += 1;
        continue;
      }
      applied += 1;
      if (newest === null || compareHlc(entry.hlc, newest) === 1) newest = entry.hlc;
    }
    if (newest !== null) {
      const observed = observeHlc(db, newest, context.wallMillis());
      if (!observed.ok) throw new Error(observed.error.code);
    }
    const seen = Math.max(...docs.map((doc) => doc.serverMillis));
    const cursor = readCursor(db, table);
    if (cursor === null || seen > cursor) writeCursor(db, table, seen);
    return { applied, ignored: plan.ignore.length, invalid };
  });
}

/**
 * Spec 8.4: for each table, reads what changed on the server since the saved cursor (minus a
 * 60-second overlap that catches late commits), page by page, and applies each page with the
 * newer-clock-wins rule. The cursor moves in the same transaction as the page, so a crash repeats
 * a page instead of skipping one. Re-applying a document is harmless.
 */
export async function pullAll(
  db: SqlExecutor,
  port: PullPort,
  context: PullContext,
): Promise<PullSummary> {
  let applied = 0;
  let ignored = 0;
  let invalid = 0;
  for (const table of PULL_ORDER) {
    const cursor = readCursor(db, table);
    const sinceMillis = cursor === null ? null : Math.max(0, cursor - PULL_OVERLAP_MS);
    let after: PullWindow['after'] = null;
    for (;;) {
      const page = await port.fetchPage(table, { sinceMillis, after }, PULL_PAGE_SIZE);
      if (page.status === 'transient') return { applied, ignored, invalid, retryLater: true };
      if (page.docs.length === 0) break;
      const outcome = applyPage(db, table, page.docs, context);
      applied += outcome.applied;
      ignored += outcome.ignored;
      invalid += outcome.invalid;
      for (const doc of page.docs) after = { serverMillis: doc.serverMillis, docId: doc.docId };
      if (page.docs.length < PULL_PAGE_SIZE) break;
    }
  }
  return { applied, ignored, invalid, retryLater: false };
}
