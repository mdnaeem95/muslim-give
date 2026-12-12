import type { SqlExecutor } from './executor.js';
import { toDonation, type StoredDonation } from './donations.js';
import { whole } from './row.js';

/** A donation with what the export adds: whether it came from monthly giving or an Eid plan, and its receipts. */
export interface ExportDonation extends StoredDonation {
  readonly monthly: boolean;
  readonly eidPlan: boolean;
  /** How many live receipts are attached. */
  readonly receipts: number;
}

/** Every live donation, oldest first, for "Export my data" (spec 10.13). Nothing is uploaded. */
export function exportDonations(db: SqlExecutor): ExportDonation[] {
  return db
    .all(
      `select d.*,
         (select count(*) from receipts r where r.donation_id = d.id and r.deleted = 0) as receipt_count
       from donations d where d.deleted = 0
       order by d.date asc, d.created_at asc, d.id asc`,
    )
    .map((raw) => ({
      ...toDonation(raw),
      monthly: raw.recurring_rule_id !== null,
      eidPlan: raw.eid_plan_id !== null,
      receipts: whole(raw.receipt_count),
    }));
}
