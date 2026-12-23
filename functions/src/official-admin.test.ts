import {
  GUARD_DAYS,
  OFFICIAL_CHECKLIST,
  REASON_LIMIT,
  REFUSE_DAYS,
  REVIEW_WAIT_MS,
  calculatedStart,
  checkDates,
  epochDayOf,
  keyYear,
  publishOfficialDates,
  rollbackOfficialDates,
  saveOfficialDraft,
  type DatesCommit,
  type DatesDraft,
  type DatesHistory,
  type MonthStarts,
  type OfficialAdminPorts,
  type PublishedDates,
} from './official-admin.js';

const NOW = 1_800_000_000_000;
const reviewer = { uid: 'u1', role: 'reviewer', secondFactor: true };
const editor = { uid: 'u2', role: 'editor', secondFactor: true };
const confirmations = [...OFFICIAL_CHECKLIST];

/** The calculated starts for 1448 AH: Ramadan on 2027-02-08, Syawal on 2027-03-09. */
const CALCULATED: MonthStarts = { '9': '2027-02-08', '10': '2027-03-09' };
const SOURCE = 'MUIS announcement, 8 Feb 2027';

interface Setup {
  readonly published?: PublishedDates | null;
  readonly draft?: DatesDraft | null;
  readonly history?: Readonly<Record<number, DatesHistory>>;
  readonly commitAnswer?: boolean;
  readonly fail?: 'read' | 'write' | 'commit';
}

function harness(setup: Setup = {}): {
  ports: OfficialAdminPorts;
  commits: DatesCommit[];
  drafts: DatesDraft[];
} {
  const commits: DatesCommit[] = [];
  const drafts: DatesDraft[] = [];
  const boom = (): Promise<never> => Promise.reject(new Error('down'));
  const ports: OfficialAdminPorts = {
    readPublished: () =>
      setup.fail === 'read' ? boom() : Promise.resolve(setup.published ?? null),
    readDraft: () => Promise.resolve(setup.draft ?? null),
    writeDraft: (_key, draft) => {
      if (setup.fail === 'write') return boom();
      drafts.push(draft);
      return Promise.resolve();
    },
    readHistory: (_key, version) => Promise.resolve(setup.history?.[version] ?? null),
    commit: (change) => {
      if (setup.fail === 'commit') return boom();
      commits.push(change);
      return Promise.resolve(setup.commitAnswer ?? true);
    },
    hash: (uid) => `h(${uid})`,
  };
  return { ports, commits, drafts };
}

const old = (version: number, monthStarts: MonthStarts = CALCULATED): PublishedDates => ({
  version,
  monthStarts,
});
const draftOf = (
  monthStarts: unknown = CALCULATED,
  ageMs = REVIEW_WAIT_MS,
  overrideReason: unknown = null,
): DatesDraft => ({
  monthStarts,
  source: SOURCE,
  overrideReason,
  enteredBy: 'h(u2)',
  enteredAtMillis: NOW - ageMs,
});
const save = (monthStarts: unknown = CALCULATED, extra: Record<string, unknown> = {}): unknown => ({
  key: 'SG_1448',
  monthStarts,
  source: SOURCE,
  ...extra,
});
const publish = (extra: Record<string, unknown> = {}): unknown => ({
  key: 'SG_1448',
  confirmations,
  ...extra,
});

describe('dates and the calculated calendar', () => {
  it('turns a date into days since 1970-01-01, leap years included', () => {
    expect(epochDayOf('1970-01-01')).toBe(0);
    expect(epochDayOf('1969-12-31')).toBe(-1);
    expect(epochDayOf('2000-02-29')).toBe(11016);
    expect(epochDayOf('2027-02-08')).toBe(20857);
    expect(epochDayOf('2028-02-29')).toBe(21243);
    expect(epochDayOf('2100-03-01')).toBe(47541);
    expect(epochDayOf('1900-03-01')).toBe(-25508);
    expect(epochDayOf('2027-04-30')).toBe(20938);
  });

  it('refuses what is not a real date', () => {
    for (const text of [
      '2027-02-29',
      '2100-02-29',
      '2000-02-30',
      '2027-13-01',
      '2027-00-10',
      '2027-04-31',
      '2027-01-00',
      '2027-1-1',
      '27-01-01',
      'soon',
      '',
    ]) {
      expect(epochDayOf(text)).toBeNull();
    }
  });

  it('gives the calculated first day of a Hijri month', () => {
    expect(calculatedStart(1448, 9)).toBe(20857);
    expect(calculatedStart(1448, 10)).toBe(20886);
    expect(calculatedStart(1356, 1)).toBe(-11981);
    expect(calculatedStart(1500, 12)).toBe(39372);
  });

  it('reads the key only for a country and a year the table covers', () => {
    expect(keyYear({ key: 'SG_1448' })).toEqual({ key: 'SG_1448', year: 1448 });
    expect(keyYear({ key: 'SG_1356' })?.year).toBe(1356);
    expect(keyYear({ key: 'SG_1500' })?.year).toBe(1500);
    for (const data of [
      null,
      [],
      'SG_1448',
      {},
      { key: 1448 },
      { key: 'sg_1448' },
      { key: 'SG-1448' },
      { key: 'SGP_1448' },
      { key: 'SG_144' },
      { key: 'SG_1355' },
      { key: 'SG_1501' },
    ]) {
      expect(keyYear(data)).toBeNull();
    }
  });
});

describe('checking the dates sent', () => {
  const check = (starts: unknown, source: unknown = SOURCE, reason?: unknown): unknown =>
    checkDates(1448, starts, source, reason);

  it('takes the calculated dates, trimming the source', () => {
    expect(check(CALCULATED, `  ${SOURCE}  `)).toEqual({
      monthStarts: CALCULATED,
      source: SOURCE,
      overrideReason: null,
    });
  });

  it('needs a source of reasonable length', () => {
    for (const source of [null, 5, '', '   ', 'x'.repeat(REASON_LIMIT + 1)]) {
      expect(check(CALCULATED, source)).toBe('source');
    }
    expect(checkDates(1448, CALCULATED, 'x'.repeat(REASON_LIMIT), null)).toMatchObject({
      overrideReason: null,
    });
  });

  it('takes a reason that is absent, null or empty as no reason, and refuses a bad one', () => {
    for (const reason of [undefined, null, '']) {
      expect(check(CALCULATED, SOURCE, reason)).toMatchObject({ overrideReason: null });
    }
    expect(check(CALCULATED, SOURCE, ' typo in the announcement ')).toMatchObject({
      overrideReason: 'typo in the announcement',
    });
    for (const reason of [5, '   ', 'x'.repeat(REASON_LIMIT + 1)]) {
      expect(check(CALCULATED, SOURCE, reason)).toBe('override-reason');
    }
  });

  it('needs the month starts as a map with at least one month', () => {
    for (const starts of [undefined, null, [], 'x', 5]) {
      expect(check(starts)).toBe('starts-not-a-map');
    }
    expect(check({})).toBe('no-starts');
  });

  it('refuses a month that is not 1 to 12 written plainly', () => {
    for (const name of ['0', '13', '9.5', '09', 'nine', '-1', '']) {
      expect(check({ [name]: '2027-02-08' })).toBe('month-number');
    }
  });

  it('refuses a date that is not text or not a real date', () => {
    for (const value of [20270208, null, '2027-02-30', 'soon', '8 Feb 2027']) {
      expect(check({ '9': value })).toBe('date');
    }
  });

  it('allows up to two days from the calculated start without a reason', () => {
    expect(GUARD_DAYS).toBe(2);
    expect(check({ '9': '2027-02-06' })).toMatchObject({ overrideReason: null });
    expect(check({ '9': '2027-02-10' })).toMatchObject({ overrideReason: null });
  });

  it('needs a reason for three to five days away, and refuses more whatever the reason', () => {
    expect(REFUSE_DAYS).toBe(5);
    for (const date of ['2027-02-11', '2027-02-05', '2027-02-13', '2027-02-03']) {
      expect(check({ '9': date })).toBe('needs-reason');
      expect(check({ '9': date }, SOURCE, 'announced late')).toMatchObject({
        overrideReason: 'announced late',
      });
    }
    for (const date of ['2027-02-14', '2027-02-02']) {
      expect(check({ '9': date }, SOURCE, 'announced late')).toBe('start-too-far');
    }
  });

  it('keeps consecutive months 29 or 30 days apart, and checks no other pair', () => {
    expect(check({ '9': '2027-02-08', '10': '2027-03-10' })).toMatchObject({});
    expect(check({ '9': '2027-02-08', '10': '2027-03-11' })).toBe('month-length');
    expect(check({ '9': '2027-02-09', '10': '2027-03-07' })).toBe('month-length');
    expect(check({ '8': '2027-01-09', '10': '2027-03-09' })).toMatchObject({});
  });
});

describe('who may save a draft', () => {
  it('needs a sign-in, a staff role and a second factor', async () => {
    const { ports, drafts } = harness();
    expect(await saveOfficialDraft(ports, null, NOW, save())).toEqual({
      ok: false,
      failure: 'unauthenticated',
      reason: 'sign-in-needed',
    });
    const nobody = { uid: 'u3', role: undefined, secondFactor: true };
    expect(await saveOfficialDraft(ports, nobody, NOW, save())).toMatchObject({
      failure: 'permission-denied',
      reason: 'not-allowed',
    });
    const noFactor = { ...editor, secondFactor: false };
    expect(await saveOfficialDraft(ports, noFactor, NOW, save())).toMatchObject({
      reason: 'second-factor-needed',
    });
    expect(drafts).toEqual([]);
  });

  it('lets an editor and a reviewer save, keeping who and when as a hash and a time', async () => {
    for (const who of [editor, reviewer]) {
      const { ports, drafts } = harness();
      expect(await saveOfficialDraft(ports, who, NOW, save())).toEqual({ ok: true, version: null });
      expect(drafts).toEqual([
        {
          monthStarts: CALCULATED,
          source: SOURCE,
          overrideReason: null,
          enteredBy: `h(${who.uid})`,
          enteredAtMillis: NOW,
        },
      ]);
    }
  });
});

describe('saving a draft', () => {
  it('refuses a key the app does not read', async () => {
    const { ports } = harness();
    for (const data of [null, { key: 'SG_1600', monthStarts: CALCULATED, source: SOURCE }]) {
      expect(await saveOfficialDraft(ports, editor, NOW, data)).toMatchObject({
        failure: 'invalid-argument',
        reason: 'official-key',
      });
    }
  });

  it('passes on why the dates were refused, and saves nothing', async () => {
    const { ports, drafts } = harness();
    expect(await saveOfficialDraft(ports, editor, NOW, save({ '9': '2027-02-14' }))).toMatchObject({
      failure: 'invalid-argument',
      reason: 'start-too-far',
    });
    expect(drafts).toEqual([]);
  });

  it('keeps the written reason with the draft', async () => {
    const { ports, drafts } = harness();
    const data = save({ '9': '2027-02-11' }, { overrideReason: 'announced late' });
    expect(await saveOfficialDraft(ports, editor, NOW, data)).toEqual({ ok: true, version: null });
    expect(drafts[0]?.overrideReason).toBe('announced late');
  });

  it('refuses a draft that drops a month already published, and allows changing one', async () => {
    const published = old(1, CALCULATED);
    const { ports, drafts } = harness({ published });
    expect(await saveOfficialDraft(ports, editor, NOW, save({ '9': '2027-02-08' }))).toMatchObject({
      failure: 'failed-precondition',
      reason: 'month-removed',
    });
    expect(
      await saveOfficialDraft(ports, editor, NOW, save({ '9': '2027-02-09', '10': '2027-03-10' })),
    ).toEqual({ ok: true, version: null });
    expect(drafts).toHaveLength(1);
  });

  it('says nothing about a failure inside, only that it was unavailable', async () => {
    for (const fail of ['read', 'write'] as const) {
      const { ports } = harness({ fail });
      expect(await saveOfficialDraft(ports, editor, NOW, save())).toEqual({
        ok: false,
        failure: 'internal',
        reason: 'unavailable',
      });
    }
  });
});

describe('publishing', () => {
  const ready = (setup: Setup = {}): ReturnType<typeof harness> =>
    harness({ draft: draftOf(), ...setup });

  it('is for a reviewer only', async () => {
    const { ports, commits } = ready();
    expect(await publishOfficialDates(ports, editor, NOW, publish())).toMatchObject({
      failure: 'permission-denied',
    });
    expect(await publishOfficialDates(ports, null, NOW, publish())).toMatchObject({
      failure: 'unauthenticated',
    });
    expect(commits).toEqual([]);
  });

  it('needs a key the app reads', async () => {
    const { ports } = ready();
    expect(await publishOfficialDates(ports, reviewer, NOW, { key: 'xx' })).toMatchObject({
      reason: 'official-key',
    });
  });

  it('needs every point of the checklist', async () => {
    const { ports, commits } = ready();
    for (const list of [undefined, 'all', [], confirmations.slice(1), ['yes', 'yes', 'yes']]) {
      expect(
        await publishOfficialDates(ports, reviewer, NOW, publish({ confirmations: list })),
      ).toMatchObject({ failure: 'invalid-argument', reason: 'checklist' });
    }
    expect(commits).toEqual([]);
  });

  it('needs a draft that has waited the review time', async () => {
    const none = harness();
    expect(await publishOfficialDates(none.ports, reviewer, NOW, publish())).toMatchObject({
      reason: 'no-draft',
    });
    const early = harness({ draft: draftOf(CALCULATED, REVIEW_WAIT_MS - 1) });
    expect(await publishOfficialDates(early.ports, reviewer, NOW, publish())).toMatchObject({
      failure: 'failed-precondition',
      reason: 'too-early',
    });
    expect(early.commits).toEqual([]);
  });

  it('publishes version 1 the first time, from a draft exactly as old as the review time', async () => {
    const { ports, commits } = ready();
    expect(await publishOfficialDates(ports, reviewer, NOW, publish())).toEqual({
      ok: true,
      version: 1,
    });
    expect(commits).toEqual([
      {
        key: 'SG_1448',
        expectedVersion: null,
        version: 1,
        monthStarts: CALCULATED,
        source: SOURCE,
        overrideReason: null,
        event: 'publish',
        fromVersion: null,
        actor: 'h(u1)',
        draftBy: 'h(u2)',
        nowMillis: NOW,
      },
    ]);
  });

  it('publishes one version above the published one, with the reason it was entered with', async () => {
    const starts = { '9': '2027-02-11', '10': '2027-03-12' };
    const { ports, commits } = harness({
      published: old(3),
      draft: draftOf(starts, REVIEW_WAIT_MS * 2, 'announced late'),
    });
    expect(await publishOfficialDates(ports, reviewer, NOW, publish())).toEqual({
      ok: true,
      version: 4,
    });
    expect(commits[0]).toMatchObject({
      expectedVersion: 3,
      version: 4,
      monthStarts: starts,
      overrideReason: 'announced late',
    });
  });

  it('checks the draft again, and refuses one that is no longer valid', async () => {
    const { ports, commits } = harness({ draft: draftOf({ '9': '2027-02-20' }) });
    expect(await publishOfficialDates(ports, reviewer, NOW, publish())).toMatchObject({
      failure: 'failed-precondition',
      reason: 'draft-invalid',
    });
    expect(commits).toEqual([]);
  });

  it('refuses a draft that drops a published month', async () => {
    const { ports, commits } = harness({
      published: old(1),
      draft: draftOf({ '9': '2027-02-08' }),
    });
    expect(await publishOfficialDates(ports, reviewer, NOW, publish())).toMatchObject({
      reason: 'month-removed',
    });
    expect(commits).toEqual([]);
  });

  it('answers that the dates changed when the version moved on meanwhile', async () => {
    const { ports } = ready({ commitAnswer: false });
    expect(await publishOfficialDates(ports, reviewer, NOW, publish())).toEqual({
      ok: false,
      failure: 'aborted',
      reason: 'dates-changed',
    });
  });

  it('says only that it was unavailable when something inside fails', async () => {
    for (const fail of ['read', 'commit'] as const) {
      const { ports } = ready({ fail });
      expect(await publishOfficialDates(ports, reviewer, NOW, publish())).toMatchObject({
        failure: 'internal',
        reason: 'unavailable',
      });
    }
  });
});

describe('rolling back', () => {
  const earlier: DatesHistory = { monthStarts: { '9': '2027-02-09' }, source: 'first notice' };
  const setup = (extra: Setup = {}): ReturnType<typeof harness> =>
    harness({ published: old(3), history: { 1: earlier }, ...extra });
  const roll = (toVersion: unknown): unknown => ({ key: 'SG_1448', toVersion });

  it('is for a reviewer only', async () => {
    const { ports, commits } = setup();
    expect(await rollbackOfficialDates(ports, editor, NOW, roll(1))).toMatchObject({
      failure: 'permission-denied',
    });
    expect(commits).toEqual([]);
  });

  it('needs a key the app reads and an earlier version number', async () => {
    const { ports } = setup();
    expect(await rollbackOfficialDates(ports, reviewer, NOW, { toVersion: 1 })).toMatchObject({
      reason: 'official-key',
    });
    for (const to of [undefined, '1', 0, -1, 1.5, 3, 4]) {
      expect(await rollbackOfficialDates(ports, reviewer, NOW, roll(to))).toMatchObject({
        failure: 'invalid-argument',
        reason: 'to-version',
      });
    }
  });

  it('needs something published, and a version that was published here', async () => {
    const none = harness();
    expect(await rollbackOfficialDates(none.ports, reviewer, NOW, roll(1))).toMatchObject({
      reason: 'nothing-published',
    });
    const { ports } = setup();
    expect(await rollbackOfficialDates(ports, reviewer, NOW, roll(2))).toMatchObject({
      failure: 'failed-precondition',
      reason: 'no-such-version',
    });
  });

  it('publishes the earlier dates as the next version, with no reason of its own', async () => {
    const { ports, commits } = setup();
    expect(await rollbackOfficialDates(ports, reviewer, NOW, roll(1))).toEqual({
      ok: true,
      version: 4,
    });
    expect(commits).toEqual([
      {
        key: 'SG_1448',
        expectedVersion: 3,
        version: 4,
        monthStarts: earlier.monthStarts,
        source: 'first notice',
        overrideReason: null,
        event: 'rollback',
        fromVersion: 1,
        actor: 'h(u1)',
        draftBy: null,
        nowMillis: NOW,
      },
    ]);
  });

  it('answers that the dates changed when the version moved on meanwhile', async () => {
    const { ports } = setup({ commitAnswer: false });
    expect(await rollbackOfficialDates(ports, reviewer, NOW, roll(1))).toMatchObject({
      failure: 'aborted',
      reason: 'dates-changed',
    });
  });

  it('says only that it was unavailable when something inside fails', async () => {
    const { ports } = setup({ fail: 'commit' });
    expect(await rollbackOfficialDates(ports, reviewer, NOW, roll(1))).toMatchObject({
      failure: 'internal',
    });
  });
});
