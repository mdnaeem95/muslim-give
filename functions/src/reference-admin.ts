/**
 * Spec 11.4, 12.6, 12.7: staff change the mosque and charity lists only through these functions,
 * which check what is sent, keep every version, and write the audit entry. The console never
 * writes Firestore itself.
 *
 * Decision D-07, as the one person who runs the app: a draft is entered, and it is published as a
 * separate step by someone with the `reviewer` role once a waiting period has passed and every
 * point of the checklist is confirmed. One person may hold both roles; the wait and the checklist
 * stand in for the second pair of eyes (recorded as a deviation in the evidence file).
 */

import { BUNDLED_ITEM_IDS } from './bundled-item-ids.js';

/** The lists the app knows: `mosques-SG`, `charities-SG`, `mosques-SA-symbolic`. */
export const LIST_ID_PATTERN = /^(mosques|charities)-[A-Z]{2}(-[a-z]+)?$/;

/** Mirrors `REFERENCE_LIMITS` in `packages/domain/src/reference/lists.ts`; the app refuses more. */
export const ITEM_LIMITS = { items: 1000, id: 100, name: 120 } as const;

/** How long a draft waits before it can be published. */
export const REVIEW_WAIT_MS = 15 * 60 * 1000;

/** Every point the reviewer must confirm to publish. */
export const CHECKLIST = [
  'names-checked-against-source',
  'spelling-checked',
  'no-name-reused',
] as const;

export type Role = 'editor' | 'reviewer';

export interface ReferenceItem {
  readonly id: string;
  readonly name: string;
  readonly active: boolean;
}

export interface Published {
  readonly version: number;
  readonly items: readonly ReferenceItem[];
}

export interface Draft {
  readonly items: unknown;
  readonly enteredBy: string;
  readonly enteredAtMillis: number;
}

/** One change to a list, written together with its history and audit entry. */
export interface Commit {
  readonly listId: string;
  /** The version the change was made against; null when no list was ever published. */
  readonly expectedVersion: number | null;
  readonly version: number;
  readonly items: readonly ReferenceItem[];
  readonly event: 'publish' | 'rollback';
  /** The version whose items were put back, for a rollback. */
  readonly fromVersion: number | null;
  /** A one-way hash of the staff member's ID, never the ID itself. */
  readonly actor: string;
  /** For a publish: a hash of who entered the draft. */
  readonly draftBy: string | null;
  readonly nowMillis: number;
}

export interface ReferenceAdminPorts {
  readonly readPublished: (listId: string) => Promise<Published | null>;
  readonly readDraft: (listId: string) => Promise<Draft | null>;
  readonly writeDraft: (listId: string, draft: Draft) => Promise<void>;
  readonly readHistory: (
    listId: string,
    version: number,
  ) => Promise<readonly ReferenceItem[] | null>;
  /**
   * In one transaction: checks the list is still at `expectedVersion`, writes `reference/{listId}`,
   * the history copy, `config/app.referenceVersions`, the audit entry, and removes the draft.
   * Answers false, writing nothing, when the list has moved on.
   */
  readonly commit: (change: Commit) => Promise<boolean>;
  readonly hash: (uid: string) => string;
}

export const REFERENCE_FAILURES = [
  'unauthenticated',
  'permission-denied',
  'invalid-argument',
  'failed-precondition',
  'aborted',
  'internal',
] as const;

export type ReferenceFailure = (typeof REFERENCE_FAILURES)[number];

export type ReferenceOutcome =
  | { readonly ok: true; readonly version: number | null }
  | { readonly ok: false; readonly failure: ReferenceFailure; readonly reason: string };

/** Who is calling: from the sign-in token, with its `role` claim as the token carried it. */
export interface Caller {
  readonly uid: string;
  readonly role: unknown;
  /** The sign-in used a second factor (spec 12.7): `sign_in_second_factor` in the token. */
  readonly secondFactor: boolean;
}

export const refuse = (failure: ReferenceFailure, reason: string): ReferenceOutcome => ({
  ok: false,
  failure,
  reason,
});

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The staff role in a token, or null for anyone else. */
export function roleOf(claim: unknown): Role | null {
  return claim === 'editor' || claim === 'reviewer' ? claim : null;
}

/** The list's items, or the reason they were refused. */
export function checkItems(raw: unknown): readonly ReferenceItem[] | string {
  if (!Array.isArray(raw)) return 'items-not-a-list';
  if (raw.length > ITEM_LIMITS.items) return 'too-many-items';
  const items: ReferenceItem[] = [];
  const seen = new Set<string>();
  for (const value of raw as unknown[]) {
    if (!isRecord(value)) return 'item-not-an-object';
    const { id, name, active } = value;
    if (typeof id !== 'string' || id === '' || id.length > ITEM_LIMITS.id) return 'item-id';
    if (typeof name !== 'string' || name.trim() === '' || name.length > ITEM_LIMITS.name) {
      return 'item-name';
    }
    if (typeof active !== 'boolean') return 'item-active';
    if (seen.has(id)) return 'item-id-repeated';
    seen.add(id);
    items.push({ id, name: name.trim(), active });
  }
  return items;
}

/**
 * Retired items stay in a list, inactive, so old entries keep resolving (spec 12.6). What must
 * stay is the published list, or, before the first publish, the list that ships in the app.
 */
function dropsAnItem(
  listId: string,
  published: Published | null,
  items: readonly ReferenceItem[],
): boolean {
  const required =
    published === null ? (BUNDLED_ITEM_IDS[listId] ?? []) : published.items.map((item) => item.id);
  const kept = new Set(items.map((item) => item.id));
  return required.some((id) => !kept.has(id));
}

function listIdOf(data: unknown): string | null {
  if (!isRecord(data)) return null;
  const { listId } = data;
  return typeof listId === 'string' && LIST_ID_PATTERN.test(listId) ? listId : null;
}

/** The caller when they hold one of the roles, or the refusal to give. */
export function staff(caller: Caller | null, allowed: readonly Role[]): Caller | ReferenceOutcome {
  if (caller === null) return refuse('unauthenticated', 'sign-in-needed');
  const role = roleOf(caller.role);
  if (role === null || !allowed.includes(role)) return refuse('permission-denied', 'not-allowed');
  if (!caller.secondFactor) return refuse('permission-denied', 'second-factor-needed');
  return caller;
}

export async function guarded(work: () => Promise<ReferenceOutcome>): Promise<ReferenceOutcome> {
  try {
    return await work();
  } catch {
    return refuse('internal', 'unavailable');
  }
}

/** The next version after the one published; the app's bundled copy counts as version 1. */
const nextVersion = (published: Published | null): number =>
  published === null ? 2 : published.version + 1;

/** An editor or reviewer saves the items for a list as a draft. Nothing the app sees changes yet. */
export function saveReferenceDraft(
  ports: ReferenceAdminPorts,
  caller: Caller | null,
  nowMillis: number,
  data: unknown,
): Promise<ReferenceOutcome> {
  return guarded(async () => {
    const who = staff(caller, ['editor', 'reviewer']);
    if ('ok' in who) return who;
    const listId = listIdOf(data);
    if (listId === null) return refuse('invalid-argument', 'list-id');
    const items = checkItems((data as Record<string, unknown>).items);
    if (typeof items === 'string') return refuse('invalid-argument', items);
    if (dropsAnItem(listId, await ports.readPublished(listId), items)) {
      return refuse('failed-precondition', 'item-removed');
    }
    await ports.writeDraft(listId, {
      items,
      enteredBy: ports.hash(who.uid),
      enteredAtMillis: nowMillis,
    });
    return { ok: true, version: null };
  });
}

/**
 * A reviewer publishes the draft: it must exist, be at least `REVIEW_WAIT_MS` old, still keep
 * every item the published list has, and every point of the checklist must be confirmed. The new
 * version is one more than the published one, so every phone sees it as newer.
 */
export function publishReferenceList(
  ports: ReferenceAdminPorts,
  caller: Caller | null,
  nowMillis: number,
  data: unknown,
): Promise<ReferenceOutcome> {
  return guarded(async () => {
    const who = staff(caller, ['reviewer']);
    if ('ok' in who) return who;
    const listId = listIdOf(data);
    if (listId === null) return refuse('invalid-argument', 'list-id');
    const { confirmations } = data as Record<string, unknown>;
    const confirmed = Array.isArray(confirmations) ? (confirmations as unknown[]) : [];
    if (!CHECKLIST.every((point) => confirmed.includes(point))) {
      return refuse('invalid-argument', 'checklist');
    }
    const draft = await ports.readDraft(listId);
    if (draft === null) return refuse('failed-precondition', 'no-draft');
    if (nowMillis - draft.enteredAtMillis < REVIEW_WAIT_MS) {
      return refuse('failed-precondition', 'too-early');
    }
    const items = checkItems(draft.items);
    if (typeof items === 'string') return refuse('failed-precondition', 'draft-invalid');
    const published = await ports.readPublished(listId);
    if (dropsAnItem(listId, published, items)) return refuse('failed-precondition', 'item-removed');
    const version = nextVersion(published);
    const done = await ports.commit({
      listId,
      expectedVersion: published === null ? null : published.version,
      version,
      items,
      event: 'publish',
      fromVersion: null,
      actor: ports.hash(who.uid),
      draftBy: draft.enteredBy,
      nowMillis,
    });
    return done ? { ok: true, version } : refuse('aborted', 'list-changed');
  });
}

/**
 * A reviewer puts an earlier version's items back. It is published as a new, higher version (the
 * phones only take a newer one), so it needs no draft and no wait: it is the way out of a bad
 * publish. Only versions published through `publishReferenceList` can be put back.
 */
export function rollbackReferenceList(
  ports: ReferenceAdminPorts,
  caller: Caller | null,
  nowMillis: number,
  data: unknown,
): Promise<ReferenceOutcome> {
  return guarded(async () => {
    const who = staff(caller, ['reviewer']);
    if ('ok' in who) return who;
    const listId = listIdOf(data);
    if (listId === null) return refuse('invalid-argument', 'list-id');
    const { toVersion } = data as Record<string, unknown>;
    if (typeof toVersion !== 'number' || !Number.isInteger(toVersion) || toVersion < 2) {
      return refuse('invalid-argument', 'to-version');
    }
    const published = await ports.readPublished(listId);
    if (published === null) return refuse('failed-precondition', 'nothing-published');
    if (toVersion >= published.version) return refuse('invalid-argument', 'to-version');
    const earlier = await ports.readHistory(listId, toVersion);
    if (earlier === null) return refuse('failed-precondition', 'no-such-version');
    const version = nextVersion(published);
    const done = await ports.commit({
      listId,
      expectedVersion: published.version,
      version,
      items: earlier,
      event: 'rollback',
      fromVersion: toVersion,
      actor: ports.hash(who.uid),
      draftBy: null,
      nowMillis,
    });
    return done ? { ok: true, version } : refuse('aborted', 'list-changed');
  });
}
