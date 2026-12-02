import {
  addMillis,
  compareHlc,
  type CivilDate,
  type Hlc,
  type Instant,
  type MonthKey,
  type NewDonation,
} from '@muslim-give/domain';
import { ensureDevice, nextHlc } from './device.js';
import { createDonation, deleteDonation, updateDonation } from './donations.js';
import type { SqlExecutor } from './executor.js';
import { reconcileLocal } from './reconcile-local.js';
import { createRule, generateDue, type RuleFields } from './recurring.js';
import { pullAll } from './sync-pull.js';
import { pushOutbox, type PushPort } from './sync-push.js';
import { FakeCloud, openExecutor } from './test-support.js';

/** Spec 8.8: simulated phones, a shared stand-in for Firestore, and many seeded runs. */

const START = '2027-03-05T00:00:00.000Z' as Instant;
const WALL = 1_800_000_000_000;
const DAY = 24 * 3600 * 1000;

/** A small seeded generator, so a failing run can be replayed from its seed. */
function generator(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const donation = (amountMinor: number, note: string | null = null): NewDonation => ({
  date: '2027-03-05' as CivilDate,
  amountMinor,
  currency: 'SGD',
  countryCode: 'SG',
  category: 'individual',
  recipientName: null,
  relationship: 'friends',
  relationshipSide: null,
  relationshipLine: null,
  occasion: 'none',
  occasionOther: null,
  givingType: 'sadaqah',
  onBehalf: 'self',
  onBehalfName: null,
  note,
  source: 'manual',
});

interface Phone {
  readonly name: string;
  readonly executor: SqlExecutor;
  readonly skewMillis: number;
  online: boolean;
}

function phone(name: string, skewMillis: number): Phone {
  const { executor } = openExecutor();
  ensureDevice(executor, name);
  return { name, executor, skewMillis, online: true };
}

const at = (minutes: number): Instant => {
  const moved = addMillis(START, minutes * 60_000);
  if (!moved.ok) throw new Error('test.time');
  return moved.value;
};

/** What a phone holds, in a comparable form. */
const snapshot = (p: Phone, table: string): unknown[] =>
  p.executor
    .all(`select * from ${table} order by id`)
    .map((row) => ({ ...row, updated_at: undefined }));

/** A sync that may be cut short: the port fails after `crashAt` calls, as if the app was killed. */
function crashing(port: PushPort, after: { calls: number }): PushPort {
  const count = (): void => {
    after.calls -= 1;
    if (after.calls < 0) throw new Error('killed');
  };
  return {
    writeBatch: async (writes) => {
      count();
      const result = await port.writeBatch(writes);
      count();
      return result;
    },
    remoteHlc: async (collection, id) => {
      count();
      return port.remoteHlc(collection, id);
    },
  };
}

async function sync(
  p: Phone,
  cloud: FakeCloud,
  minute: number,
  crashAfter: number | null = null,
): Promise<void> {
  const client = cloud.client(() => p.online);
  const wall = (): number => WALL + minute * 60_000 + p.skewMillis;
  try {
    const budget = { calls: crashAfter ?? Number.MAX_SAFE_INTEGER };
    await pushOutbox(p.executor, crashing(client, budget), {
      now: () => at(minute),
      random: () => 0,
    });
    await pullAll(p.executor, client, { wallMillis: wall });
    reconcileLocal(p.executor, at(minute), wall());
  } catch (error) {
    if (!(error instanceof Error) || error.message !== 'killed') throw error;
  }
}

interface Best {
  hlc: Hlc;
  deleted: number;
  amount: number;
}

/**
 * 300 seeded runs keep CI fast. The long version of spec 8.8 (10,000 runs) is
 * `CONVERGENCE_RUNS=10000 pnpm --filter @muslim-give/local-db test sync-convergence`.
 */
const DEFAULT_RUNS = 300;
const requested = Number(process.env.CONVERGENCE_RUNS);
const RUNS = Number.isInteger(requested) && requested > 0 ? requested : DEFAULT_RUNS;
/** Generous per run, so a long run is not cut off by Jest's 5 second default. */
const TIMEOUT_MS = Math.max(5_000, RUNS * 100);
const STEPS = 45;

describe('spec 8.8 two phones converge', () => {
  const convergence = async (): Promise<void> => {
    for (let seed = 1; seed <= RUNS; seed++) {
      const random = generator(seed);
      const pick = (n: number): number => Math.floor(random() * n);
      const skews = [0, 3 * DAY, -3 * DAY];
      const phones = [phone('A', skews[pick(3)] ?? 0), phone('B', skews[pick(3)] ?? 0)];
      const cloud = new FakeCloud();
      const best = new Map<string, Best>();
      let created = 0;

      /** An edit made after seeing a version must be later than that version, whatever the clocks say. */
      const heldHlc = (p: Phone, id: string): Hlc | null => {
        const [row] = p.executor.all('select hlc from donations where id = ?', [id]);
        return row === undefined ? null : (String(row.hlc) as Hlc);
      };
      const mustBeLater = (p: Phone, id: string, before: Hlc | null): void => {
        const after = heldHlc(p, id);
        if (before !== null && after !== null) expect(compareHlc(after, before)).toBe(1);
      };

      const remember = (p: Phone, id: string): void => {
        const [row] = p.executor.all(
          'select hlc, deleted, amount_minor from donations where id = ?',
          [id],
        );
        if (row === undefined) return;
        const hlc = String(row.hlc) as Hlc;
        const known = best.get(id);
        if (known === undefined || compareHlc(hlc, known.hlc) === 1) {
          best.set(id, { hlc, deleted: Number(row.deleted), amount: Number(row.amount_minor) });
        }
      };

      for (let step = 0; step < STEPS; step++) {
        const p = phones[pick(2)];
        if (p === undefined) continue;
        const wall = WALL + step * 60_000 + p.skewMillis;
        const now = at(step);
        const roll = random();
        const live = p.executor
          .all('select id from donations where deleted = 0 order by id')
          .map((r) => String(r.id));
        const target = live[pick(Math.max(1, live.length))];
        if (roll < 0.3) {
          created += 1;
          const id = `d${String(seed)}_${String(created)}`;
          const hlc = nextHlc(p.executor, wall);
          if (!hlc.ok) throw new Error(hlc.error.code);
          createDonation(p.executor, {
            id,
            now,
            hlc: hlc.value,
            donation: donation(100 + pick(900)),
          });
          remember(p, id);
        } else if (roll < 0.5 && target !== undefined) {
          const hlc = nextHlc(p.executor, wall);
          if (!hlc.ok) throw new Error(hlc.error.code);
          const before = heldHlc(p, target);
          updateDonation(p.executor, {
            id: target,
            now,
            hlc: hlc.value,
            donation: donation(100 + pick(900), 'edited'),
          });
          mustBeLater(p, target, before);
          remember(p, target);
        } else if (roll < 0.6 && target !== undefined) {
          const before = heldHlc(p, target);
          deleteDonation(p.executor, target, now, wall);
          mustBeLater(p, target, before);
          remember(p, target);
        } else if (roll < 0.9) {
          await sync(p, cloud, step, random() < 0.2 ? pick(4) : null);
        } else {
          p.online = !p.online;
        }
      }

      for (const p of phones) p.online = true;
      for (let round = 0; round < 3; round++) {
        for (const p of phones) await sync(p, cloud, 1000 + round * 60);
      }

      const [a, b] = phones;
      if (a === undefined || b === undefined) throw new Error('test.phones');
      expect(snapshot(a, 'donations')).toEqual(snapshot(b, 'donations'));
      expect(snapshot(a, 'recurring_occurrences')).toEqual(snapshot(b, 'recurring_occurrences'));
      for (const [id, wanted] of best) {
        const [row] = a.executor.all(
          'select hlc, deleted, amount_minor from donations where id = ?',
          [id],
        );
        expect({ id, hlc: row?.hlc, deleted: row?.deleted, amount: row?.amount_minor }).toEqual({
          id,
          hlc: wanted.hlc,
          deleted: wanted.deleted,
          amount: wanted.amount,
        });
      }
      for (const p of phones) {
        expect(p.executor.all('select seq from outbox').length).toBe(0);
      }
    }
  };

  it(
    `ends with the same records on both phones, and the newest change of each record kept (${String(RUNS)} seeded runs, clock skew up to 3 days, offline spells, kills mid-sync)`,
    convergence,
    TIMEOUT_MS,
  );
});

describe('spec 8.8 monthly giving made on two offline phones is one donation', () => {
  const fields: RuleFields = {
    amountMinor: 5000,
    currency: 'SGD',
    countryCode: 'SG',
    category: 'mosque',
    recipientName: 'Masjid Sultan',
    relationship: null,
    relationshipSide: null,
    relationshipLine: null,
    occasion: 'none',
    occasionOther: null,
    givingType: 'sadaqah',
    onBehalf: 'self',
    onBehalfName: null,
    note: null,
    dayOfMonth: 15,
    startMonth: '2027-01' as MonthKey,
    mode: 'auto',
  };

  it('keeps exactly one donation and one occurrence for the month on both phones and in the cloud', async () => {
    const cloud = new FakeCloud();
    const a = phone('A', 0);
    const b = phone('B', 3 * DAY);
    const hlc = nextHlc(a.executor, WALL);
    if (!hlc.ok) throw new Error(hlc.error.code);
    createRule(a.executor, {
      id: 'rule1',
      now: at(0),
      hlc: hlc.value,
      rule: fields,
      resumeFromMonth: null,
      backfillDecided: true,
    });
    await sync(a, cloud, 1);
    await sync(b, cloud, 2);
    a.online = false;
    b.online = false;
    const today = '2027-03-20' as CivilDate;
    expect(generateDue(a.executor, today, at(10), WALL + 600_000).ok).toBe(true);
    expect(generateDue(b.executor, today, at(11), WALL + 660_000 + 3 * DAY).ok).toBe(true);
    a.online = true;
    b.online = true;
    for (let round = 0; round < 3; round++) {
      await sync(a, cloud, 20 + round);
      await sync(b, cloud, 30 + round);
    }
    for (const p of [a, b]) {
      expect(
        p.executor.all(
          "select id from donations where deleted = 0 and recurring_rule_id = 'rule1' and occurrence_month = '2027-03'",
        ),
      ).toHaveLength(1);
      expect(
        p.executor.all(
          "select id from recurring_occurrences where rule_id = 'rule1' and month = '2027-03'",
        ),
      ).toHaveLength(1);
    }
    expect(snapshot(a, 'donations')).toEqual(snapshot(b, 'donations'));
    expect(snapshot(a, 'recurring_occurrences')).toEqual(snapshot(b, 'recurring_occurrences'));
    expect(cloud.tables.get('donations')?.size).toBe(
      a.executor.all('select id from donations').length,
    );
  });
});
