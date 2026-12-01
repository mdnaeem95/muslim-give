import { err, ok, type AppError, type Hlc, type Instant, type Result } from '@muslim-give/domain';
import { nextHlc } from './device.js';
import type { SqlExecutor } from './executor.js';
import { recordChange } from './outbox.js';
import { text, whole } from './row.js';

/** The monthly budget (spec 7.5 `budget`, R-BUD-01): an amount with the currency it was set in. */
export interface StoredBudget {
  readonly monthlyAmountMinor: number;
  readonly currency: string;
}

interface BudgetRow extends StoredBudget {
  readonly createdAt: string;
}

function readRow(db: SqlExecutor): BudgetRow | null {
  const [row] = db.all("select * from budget where id = 'budget' and deleted = 0");
  if (row === undefined) return null;
  return {
    createdAt: text(row.created_at),
    monthlyAmountMinor: whole(row.monthly_amount_minor),
    currency: text(row.currency),
  };
}

/** The budget, or null when none has been set (which the screens treat as "no budget"). */
export function readBudget(db: SqlExecutor): StoredBudget | null {
  const row = readRow(db);
  return row === null
    ? null
    : { monthlyAmountMinor: row.monthlyAmountMinor, currency: row.currency };
}

function payloadOf(
  budget: StoredBudget,
  createdAt: string,
  updatedAt: Instant,
  hlc: Hlc,
): Record<string, unknown> {
  return {
    id: 'budget',
    createdAt,
    updatedAt,
    monthlyAmountMinor: budget.monthlyAmountMinor,
    currency: budget.currency,
    _hlc: hlc,
    _deleted: false,
  };
}

/**
 * Sets the monthly budget (R-BUD-01) and queues the whole record for upload, together (spec 8.2).
 * An amount of 0 means "no budget". The first save creates the row; later saves replace the amount
 * and currency and keep the creation time.
 */
export function saveBudget(
  db: SqlExecutor,
  budget: StoredBudget,
  now: Instant,
  wallMillis: number,
): Result<void, AppError> {
  if (!Number.isSafeInteger(budget.monthlyAmountMinor) || budget.monthlyAmountMinor < 0) {
    return err({ code: 'budget.invalid_amount' });
  }
  return db.transaction(() => {
    const hlc = nextHlc(db, wallMillis);
    if (!hlc.ok) return hlc;
    const existing = readRow(db);
    const createdAt = existing === null ? now : existing.createdAt;
    recordChange(
      db,
      {
        collection: 'budget',
        recordId: 'budget',
        op: 'upsert',
        hlc: hlc.value,
        payload: payloadOf(budget, createdAt, now, hlc.value),
      },
      () => {
        db.run(
          `insert into budget (id, created_at, updated_at, hlc, monthly_amount_minor, currency)
           values ('budget', ?, ?, ?, ?, ?)
           on conflict (id) do update set updated_at = excluded.updated_at, hlc = excluded.hlc,
             monthly_amount_minor = excluded.monthly_amount_minor, currency = excluded.currency,
             deleted = 0`,
          [createdAt, now, hlc.value, budget.monthlyAmountMinor, budget.currency],
        );
      },
    );
    return ok(undefined);
  });
}
