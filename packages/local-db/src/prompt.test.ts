import type { CivilDate, Hlc, Instant, NewDonation } from '@muslim-give/domain';
import { createDonation, deleteDonation } from './donations.js';
import type { SqlExecutor } from './executor.js';
import { pendingCount, takeBatch } from './outbox.js';
import { firstOpen } from './profile.js';
import { liveDonationCount, readPromptState, recordPromptShown } from './prompt.js';
import { openExecutor, type TestDb } from './test-support.js';

const NOW = '2027-03-05T01:02:03.000Z' as Instant;
const LATER = '2027-03-20T08:00:00.000Z' as Instant;
const HLC = '000001800000000-00000-dev' as Hlc;

const gift: NewDonation = {
  date: '2027-03-05' as CivilDate,
  amountMinor: 1250,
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
  note: null,
  source: 'manual',
};

let db: TestDb;
let executor: SqlExecutor;
beforeEach(() => {
  ({ db, executor } = openExecutor());
  firstOpen(executor, {
    installId: 'install-one',
    now: NOW,
    wallMillis: 1000,
    homeCountryCode: 'SG',
    homeCurrency: 'SGD',
  });
});

describe('the prompt state (spec 9.2)', () => {
  it('starts as never asked, with nothing stored', () => {
    expect(readPromptState(executor)).toEqual({ timesAsked: 0, lastAskedAt: null });
  });

  it('records the first ask: one ask, stamped, and queued for upload', () => {
    const before = pendingCount(executor);
    const result = recordPromptShown(executor, NOW, 2000);
    expect(result).toEqual({ ok: true, value: { timesAsked: 1, lastAskedAt: NOW } });
    expect(readPromptState(executor)).toEqual({ timesAsked: 1, lastAskedAt: NOW });
    expect(pendingCount(executor)).toBe(before + 1);
    const queued = takeBatch(executor, NOW).find((item) => item.collection === 'prompt_state');
    expect(queued?.recordId).toBe('prompt_state');
    expect(queued?.op).toBe('upsert');
    const payload = JSON.parse(queued?.payload ?? '{}') as Record<string, unknown>;
    expect(payload).toMatchObject({
      id: 'prompt_state',
      createdAt: NOW,
      updatedAt: NOW,
      timesAsked: 1,
      lastAskedAt: NOW,
      _deleted: false,
    });
  });

  it('records the second ask on the same row, keeping when it was created, and a third stays at two', () => {
    recordPromptShown(executor, NOW, 2000);
    const second = recordPromptShown(executor, LATER, 3000);
    expect(second).toEqual({ ok: true, value: { timesAsked: 2, lastAskedAt: LATER } });
    const third = recordPromptShown(executor, LATER, 4000);
    expect(third).toEqual({ ok: true, value: { timesAsked: 2, lastAskedAt: LATER } });
    const rows = executor.all('select created_at, updated_at, times_asked from prompt_state');
    expect(rows).toHaveLength(1);
    expect([rows[0]?.created_at, rows[0]?.updated_at, rows[0]?.times_asked]).toEqual([
      NOW,
      LATER,
      2,
    ]);
  });

  it('writes nothing when the change clock is missing', () => {
    db.exec('delete from device');
    const before = pendingCount(executor);
    const result = recordPromptShown(executor, NOW, 2000);
    expect(result.ok ? '' : result.error.code).toBe('device.missing');
    expect(pendingCount(executor)).toBe(before);
    expect(executor.all('select * from prompt_state')).toEqual([]);
  });

  it('treats a corrupt stored time as a corrupt row', () => {
    recordPromptShown(executor, NOW, 2000);
    db.exec("update prompt_state set last_asked_at = 'not a time'");
    expect(() => readPromptState(executor)).toThrow('row.corrupt');
  });

  it('reads a stored row that has not been asked yet', () => {
    db.exec(
      `insert into prompt_state (id, created_at, updated_at, hlc, times_asked, last_asked_at)
       values ('prompt_state', '${NOW}', '${NOW}', '${HLC}', 0, null)`,
    );
    expect(readPromptState(executor)).toEqual({ timesAsked: 0, lastAskedAt: null });
  });

  it('ignores a deleted row', () => {
    recordPromptShown(executor, NOW, 2000);
    db.exec('update prompt_state set deleted = 1');
    expect(readPromptState(executor)).toEqual({ timesAsked: 0, lastAskedAt: null });
  });

  it('starts again from one ask when the stored row was deleted', () => {
    recordPromptShown(executor, NOW, 2000);
    db.exec('update prompt_state set deleted = 1');
    recordPromptShown(executor, LATER, 3000);
    expect(readPromptState(executor)).toEqual({ timesAsked: 1, lastAskedAt: LATER });
    expect(executor.all('select deleted from prompt_state')).toHaveLength(1);
  });
});

describe('the live donation count', () => {
  it('counts donations that have not been deleted', () => {
    expect(liveDonationCount(executor)).toBe(0);
    for (const id of ['a', 'b', 'c']) {
      createDonation(executor, { id, now: NOW, hlc: HLC, donation: gift });
    }
    expect(liveDonationCount(executor)).toBe(3);
    deleteDonation(executor, 'b', LATER, 5000);
    expect(liveDonationCount(executor)).toBe(2);
  });
});
