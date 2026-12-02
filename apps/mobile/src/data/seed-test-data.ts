import type { CivilDate } from '@muslim-give/domain';
import { createDonation, nextHlc, type SqlExecutor } from '@muslim-give/local-db';
import { testDonations } from '../lib/test-data';
import { newId } from '../platform/random';
import { readSystemInstant, readSystemMillis } from '../platform/system-clock';

/**
 * Adds `count` test donations through the same write path as the Log form, in one transaction, so
 * a failure keeps none of them. Staging builds only (see `canSendTestReport`); used for the speed
 * checks on a phone. Returns how many were added.
 */
export function seedTestDonations(db: SqlExecutor, count: number, today: CivilDate): number {
  const donations = testDonations(count, today);
  db.transaction(() => {
    for (const donation of donations) {
      const wallMillis = readSystemMillis();
      const hlc = nextHlc(db, wallMillis);
      if (!hlc.ok) throw new Error(hlc.error.code);
      createDonation(db, {
        id: newId(wallMillis),
        now: readSystemInstant(),
        hlc: hlc.value,
        donation,
      });
    }
  });
  return donations.length;
}
