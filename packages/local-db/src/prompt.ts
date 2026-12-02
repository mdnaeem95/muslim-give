import {
  err,
  markPromptShown,
  ok,
  parseInstant,
  type AppError,
  type Hlc,
  type Instant,
  type PromptState,
  type Result,
} from '@muslim-give/domain';
import { nextHlc } from './device.js';
import type { SqlExecutor } from './executor.js';
import { recordChange } from './outbox.js';
import { nullableText, text, whole } from './row.js';

const NEVER_ASKED: PromptState = { timesAsked: 0, lastAskedAt: null };

/** How often the "Create free account" prompt has been shown (spec 7.5 `prompt_state`, 9.2). */
export function readPromptState(db: SqlExecutor): PromptState {
  const [row] = db.all("select * from prompt_state where id = 'prompt_state' and deleted = 0");
  if (row === undefined) return NEVER_ASKED;
  const timesAsked = whole(row.times_asked);
  const asked = nullableText(row.last_asked_at);
  const parsed = asked === null ? null : parseInstant(asked);
  if (parsed !== null && !parsed.ok) throw new Error('row.corrupt');
  return {
    timesAsked: timesAsked === 0 ? 0 : timesAsked === 1 ? 1 : 2,
    lastAskedAt: parsed === null ? null : parsed.value,
  };
}

/** Donations that are not deleted: what the prompt thresholds count (spec 9.2). */
export function liveDonationCount(db: SqlExecutor): number {
  return db
    .all('select count(*) as n from donations where deleted = 0')
    .reduce((total, row) => total + whole(row.n), 0);
}

function payloadOf(
  state: PromptState,
  createdAt: string,
  updatedAt: Instant,
  hlc: Hlc,
): Record<string, unknown> {
  return {
    id: 'prompt_state',
    createdAt,
    updatedAt,
    timesAsked: state.timesAsked,
    lastAskedAt: state.lastAskedAt,
    _hlc: hlc,
    _deleted: false,
  };
}

/**
 * Records that the prompt is being shown now: one more ask, stamped with the time, and queued for
 * upload together (spec 9.2: stamped when shown, not when answered, so killing the app cannot
 * cause a third ask). Returns the new state.
 */
export function recordPromptShown(
  db: SqlExecutor,
  now: Instant,
  wallMillis: number,
): Result<PromptState, AppError> {
  return db.transaction(() => {
    const [existing] = db.all("select created_at from prompt_state where id = 'prompt_state'");
    const next = markPromptShown(readPromptState(db), now);
    const hlc = nextHlc(db, wallMillis);
    if (!hlc.ok) return err(hlc.error);
    const createdAt = existing === undefined ? now : text(existing.created_at);
    recordChange(
      db,
      {
        collection: 'prompt_state',
        recordId: 'prompt_state',
        op: 'upsert',
        hlc: hlc.value,
        payload: payloadOf(next, createdAt, now, hlc.value),
      },
      () => {
        db.run(
          `insert into prompt_state (id, created_at, updated_at, hlc, times_asked, last_asked_at)
           values ('prompt_state', ?, ?, ?, ?, ?)
           on conflict (id) do update set updated_at = excluded.updated_at, hlc = excluded.hlc,
             times_asked = excluded.times_asked, last_asked_at = excluded.last_asked_at,
             deleted = 0`,
          [createdAt, now, hlc.value, next.timesAsked, next.lastAskedAt],
        );
      },
    );
    return ok(next);
  });
}
