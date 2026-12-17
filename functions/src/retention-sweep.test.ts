import {
  DAY_MS,
  GUESTS_PER_RUN,
  GUEST_DAYS,
  TOMBSTONE_COLLECTIONS,
  TOMBSTONE_DAYS,
  TOMBSTONE_PAGE,
  TOMBSTONE_PAGES_PER_RUN,
  parseMillis,
  retentionDays,
  runRetentionSweep,
  type AuthRecord,
  type RetentionAudit,
  type RetentionOptions,
  type RetentionPorts,
  type UserPage,
} from './retention-sweep.js';

const NOW = Date.parse('2027-06-01T00:00:00Z');
const OPTIONS: RetentionOptions = { guestDays: GUEST_DAYS, tombstoneDays: TOMBSTONE_DAYS };
const ago = (days: number): number => NOW - days * DAY_MS;

const user = (uid: string, over: Partial<AuthRecord> = {}): AuthRecord => ({
  uid,
  anonymous: true,
  createdAt: ago(500),
  signedInAt: ago(500),
  refreshedAt: ago(400),
  ...over,
});

interface Harness {
  readonly ports: RetentionPorts;
  readonly calls: string[];
  readonly audits: RetentionAudit[];
  readonly queried: { collection: string; cutoff: number; limit: number }[];
}

interface Setup {
  readonly pages?: readonly (readonly AuthRecord[])[];
  readonly lastSeen?: Readonly<Record<string, number | null>>;
  readonly failLastSeen?: string;
  readonly failData?: string;
  readonly failUser?: string;
  readonly failList?: boolean;
  /** Tombstone paths per collection, handed out one page at a time. */
  readonly tombstones?: Readonly<Record<string, readonly string[]>>;
  /** A collection whose query always returns a full page. */
  readonly endless?: string;
  readonly failCollection?: string;
  readonly failFile?: boolean;
}

function harness(setup: Setup = {}): Harness {
  const calls: string[] = [];
  const audits: RetentionAudit[] = [];
  const queried: Harness['queried'] = [];
  const pages = setup.pages ?? [[]];
  const left = new Map<string, string[]>(
    Object.entries(setup.tombstones ?? {}).map(([name, paths]) => [name, [...paths]]),
  );
  const ports: RetentionPorts = {
    listUsers: (token) => {
      calls.push(`list ${token ?? 'first'}`);
      if (setup.failList === true) return Promise.reject(new Error('list failed'));
      const index = token === undefined ? 0 : Number(token);
      const page: UserPage = {
        users: pages[index] ?? [],
        next: index + 1 < pages.length ? String(index + 1) : undefined,
      };
      return Promise.resolve(page);
    },
    lastSeenMillis: (uid) => {
      calls.push(`seen ${uid}`);
      if (setup.failLastSeen === uid) return Promise.reject(new Error('seen failed: ' + uid));
      return Promise.resolve(setup.lastSeen?.[uid] ?? null);
    },
    deleteData: (uid) => {
      calls.push(`data ${uid}`);
      return setup.failData === uid ? Promise.reject(new Error('boom')) : Promise.resolve();
    },
    deleteUser: (uid) => {
      calls.push(`user ${uid}`);
      return setup.failUser === uid ? Promise.reject(new Error('boom')) : Promise.resolve();
    },
    oldTombstones: (collection, cutoff, limit) => {
      queried.push({ collection, cutoff, limit });
      if (setup.failCollection === collection) return Promise.reject(new Error('query failed'));
      if (setup.endless === collection) {
        return Promise.resolve(
          Array.from({ length: limit }, (_, n) => `${collection}/${String(n)}`),
        );
      }
      const pending = left.get(collection) ?? [];
      return Promise.resolve(pending.splice(0, limit));
    },
    deleteDocs: (paths) => {
      calls.push(`docs ${String(paths.length)}`);
      return Promise.resolve();
    },
    deleteFile: (name) => {
      calls.push(`file ${name}`);
      return setup.failFile === true ? Promise.reject(new Error('file failed')) : Promise.resolve();
    },
    hash: (uid) => `hash(${uid})`,
    audit: (entry) => audits.push(entry),
  };
  return { ports, calls, audits, queried };
}

describe('parseMillis and retentionDays', () => {
  it('reads a time, and answers null for none or nonsense', () => {
    expect(parseMillis('2027-06-01T00:00:00Z')).toBe(NOW);
    expect(parseMillis(null)).toBeNull();
    expect(parseMillis('not a time')).toBeNull();
  });

  it('takes a whole number of days of at least 1, otherwise the fallback', () => {
    expect(retentionDays('30', 365)).toBe(30);
    expect(retentionDays(undefined, 365)).toBe(365);
    expect(retentionDays('0', 365)).toBe(365);
    expect(retentionDays('-5', 365)).toBe(365);
    expect(retentionDays('1.5', 365)).toBe(365);
    expect(retentionDays('abc', 365)).toBe(365);
  });
});

describe('runRetentionSweep, guests (spec 12.2, D-23)', () => {
  it('deletes the data, then the user, of a guest that is old by every measure, and audits a hash', async () => {
    const { ports, calls, audits } = harness({ pages: [[user('g1')]], lastSeen: { g1: ago(400) } });
    const result = await runRetentionSweep(ports, NOW, OPTIONS);
    expect(result).toMatchObject({ guestsDeleted: 1, failures: 0 });
    expect(calls.filter((call) => /^(data|user) /.test(call))).toEqual(['data g1', 'user g1']);
    expect(audits).toContainEqual({
      event: 'retentionSweep',
      kind: 'guest',
      uidHash: 'hash(g1)',
      outcome: 'deleted',
      stage: 'done',
    });
    expect(JSON.stringify(audits)).not.toContain('"g1"');
  });

  it('deletes a guest that has no lastSeenAt at all when its Auth times are old', async () => {
    const { ports } = harness({ pages: [[user('g1')]] });
    expect(await runRetentionSweep(ports, NOW, OPTIONS)).toMatchObject({ guestsDeleted: 1 });
  });

  it('never touches a linked account, and does not even look it up', async () => {
    const { ports, calls } = harness({ pages: [[user('a1', { anonymous: false })]] });
    expect(await runRetentionSweep(ports, NOW, OPTIONS)).toMatchObject({ guestsDeleted: 0 });
    expect(calls.filter((call) => !call.startsWith('docs'))).toEqual(['list first']);
  });

  it.each([
    ['created', { createdAt: ago(10) }],
    ['signed in', { signedInAt: ago(10) }],
    ['token refreshed', { refreshedAt: ago(10) }],
  ] as const)('keeps a guest whose Auth record shows recent activity (%s)', async (_name, over) => {
    const { ports, calls } = harness({ pages: [[user('g1', over)]] });
    expect(await runRetentionSweep(ports, NOW, OPTIONS)).toMatchObject({ guestsDeleted: 0 });
    expect(calls.filter((call) => !call.startsWith('docs'))).toEqual(['list first']);
  });

  it('keeps a guest whose lastSeenAt is recent even when the Auth record is old', async () => {
    const { ports, calls } = harness({ pages: [[user('g1')]], lastSeen: { g1: ago(5) } });
    expect(await runRetentionSweep(ports, NOW, OPTIONS)).toMatchObject({ guestsDeleted: 0 });
    expect(calls).not.toContain('data g1');
  });

  it('keeps a guest for which no time at all is known', async () => {
    const unknown = user('g1', { createdAt: null, signedInAt: null, refreshedAt: null });
    const { ports, calls } = harness({ pages: [[unknown]], lastSeen: { g1: null } });
    expect(await runRetentionSweep(ports, NOW, OPTIONS)).toMatchObject({ guestsDeleted: 0 });
    expect(calls).not.toContain('data g1');
  });

  it('uses the guest cutoff of exactly guestDays', async () => {
    const edge = user('g1', { createdAt: ago(365), signedInAt: null, refreshedAt: null });
    const justOld = user('g2', { createdAt: ago(366), signedInAt: null, refreshedAt: null });
    const { ports } = harness({ pages: [[edge, justOld]] });
    const result = await runRetentionSweep(ports, NOW, OPTIONS);
    expect(result.guestsDeleted).toBe(1);
  });

  it('reads every page of users', async () => {
    const { ports, calls } = harness({ pages: [[user('g1')], [user('g2')]] });
    expect(await runRetentionSweep(ports, NOW, OPTIONS)).toMatchObject({ guestsDeleted: 2 });
    expect(calls.filter((call) => call.startsWith('list '))).toEqual(['list first', 'list 1']);
  });

  it('stops after the per-run limit', async () => {
    const many = Array.from({ length: GUESTS_PER_RUN + 5 }, (_, n) => user(`g${String(n)}`));
    const { ports } = harness({ pages: [many, [user('late')]] });
    const result = await runRetentionSweep(ports, NOW, OPTIONS);
    expect(result.guestsDeleted).toBe(GUESTS_PER_RUN);
  });

  it('counts a failed lastSeenAt lookup, audits it, and carries on with the next guest', async () => {
    const { ports, audits } = harness({ pages: [[user('g1'), user('g2')]], failLastSeen: 'g1' });
    const result = await runRetentionSweep(ports, NOW, OPTIONS);
    expect(result).toMatchObject({ guestsDeleted: 1, failures: 1 });
    expect(audits).toContainEqual({
      event: 'retentionSweep',
      kind: 'guest',
      uidHash: 'hash(g1)',
      outcome: 'failed',
      stage: 'lastSeen',
    });
    expect(JSON.stringify(audits)).not.toContain('seen failed');
  });

  it.each([
    ['data', { failData: 'g1' }, ['data g1', 'data g2', 'user g2']],
    ['user', { failUser: 'g1' }, ['data g1', 'user g1', 'data g2', 'user g2']],
  ] as const)(
    'stops at a failed %s step for that guest only, audits the stage, and carries on',
    async (stage, fail, expected) => {
      const { ports, calls, audits } = harness({ pages: [[user('g1'), user('g2')]], ...fail });
      const result = await runRetentionSweep(ports, NOW, OPTIONS);
      expect(result).toMatchObject({ guestsDeleted: 1, failures: 1 });
      expect(calls.filter((call) => /^(data|user) /.test(call))).toEqual(expected);
      expect(audits).toContainEqual({
        event: 'retentionSweep',
        kind: 'guest',
        uidHash: 'hash(g1)',
        outcome: 'failed',
        stage,
      });
    },
  );

  it('counts a failure to list users, and still purges tombstones', async () => {
    const { ports, calls } = harness({
      failList: true,
      tombstones: { donations: ['users/u/donations/a'] },
    });
    const result = await runRetentionSweep(ports, NOW, OPTIONS);
    expect(result).toMatchObject({ guestsDeleted: 0, tombstonesPurged: 1, failures: 1 });
    expect(calls).toContain('docs 1');
  });
});

describe('runRetentionSweep, tombstones (spec 12.2)', () => {
  it('asks every collection for tombstones older than tombstoneDays', async () => {
    const { ports, queried } = harness();
    await runRetentionSweep(ports, NOW, OPTIONS);
    expect(queried.map((query) => query.collection)).toEqual([...TOMBSTONE_COLLECTIONS]);
    for (const query of queried) {
      expect(query.cutoff).toBe(NOW - TOMBSTONE_DAYS * DAY_MS);
      expect(query.limit).toBe(TOMBSTONE_PAGE);
    }
  });

  it('deletes what it finds and counts it', async () => {
    const { ports, calls, audits } = harness({
      tombstones: { donations: ['users/u/donations/a', 'users/u/donations/b'] },
    });
    const result = await runRetentionSweep(ports, NOW, OPTIONS);
    expect(result).toMatchObject({ tombstonesPurged: 2, failures: 0 });
    expect(calls).toContain('docs 2');
    expect(calls.some((call) => call.startsWith('file '))).toBe(false);
    expect(audits).toContainEqual({
      event: 'retentionSweep',
      kind: 'tombstones',
      collection: 'donations',
      purged: 2,
      outcome: 'purged',
    });
  });

  it('deletes a receipt tombstone’s Storage object before its document', async () => {
    const { ports, calls } = harness({ tombstones: { receipts: ['users/u/receipts/r1'] } });
    await runRetentionSweep(ports, NOW, OPTIONS);
    const file = calls.indexOf('file users/u/receipts/r1');
    expect(file).toBeGreaterThan(-1);
    expect(calls.indexOf('docs 1')).toBeGreaterThan(file);
  });

  it('keeps the document when its file cannot be deleted, so the next run tries again', async () => {
    const { ports, calls } = harness({
      tombstones: { receipts: ['users/u/receipts/r1'] },
      failFile: true,
    });
    const result = await runRetentionSweep(ports, NOW, OPTIONS);
    expect(result).toMatchObject({ tombstonesPurged: 0, failures: 1 });
    expect(calls).not.toContain('docs 1');
  });

  it('goes on to the next page while pages are full, and stops at a short one', async () => {
    const paths = Array.from(
      { length: TOMBSTONE_PAGE + 3 },
      (_, n) => `users/u/donations/${String(n)}`,
    );
    const { ports, calls, queried } = harness({ tombstones: { donations: paths } });
    const result = await runRetentionSweep(ports, NOW, OPTIONS);
    expect(result.tombstonesPurged).toBe(TOMBSTONE_PAGE + 3);
    expect(calls.filter((call) => call.startsWith('docs '))).toEqual([
      `docs ${String(TOMBSTONE_PAGE)}`,
      'docs 3',
    ]);
    expect(queried.filter((query) => query.collection === 'donations')).toHaveLength(2);
  });

  it('stops a collection after the per-run page limit', async () => {
    const { ports, queried } = harness({ endless: 'reminders' });
    const result = await runRetentionSweep(ports, NOW, OPTIONS);
    expect(queried.filter((query) => query.collection === 'reminders')).toHaveLength(
      TOMBSTONE_PAGES_PER_RUN,
    );
    expect(result.tombstonesPurged).toBe(TOMBSTONE_PAGES_PER_RUN * TOMBSTONE_PAGE);
  });

  it('counts a failing collection, audits it, and carries on with the rest', async () => {
    const { ports, audits, queried } = harness({
      failCollection: 'receipts',
      tombstones: { eidPeople: ['users/u/eidPeople/p'] },
    });
    const result = await runRetentionSweep(ports, NOW, OPTIONS);
    expect(result).toMatchObject({ tombstonesPurged: 1, failures: 1 });
    expect(queried.map((query) => query.collection)).toContain('eidPacketGroups');
    expect(audits).toContainEqual({
      event: 'retentionSweep',
      kind: 'tombstones',
      collection: 'receipts',
      purged: 0,
      outcome: 'failed',
    });
    expect(JSON.stringify(audits)).not.toContain('query failed');
  });

  it('writes one summary entry last', async () => {
    const { ports, audits } = harness({ pages: [[user('g1')]] });
    await runRetentionSweep(ports, NOW, OPTIONS);
    expect(audits[audits.length - 1]).toEqual({
      event: 'retentionSweep',
      kind: 'summary',
      guestsDeleted: 1,
      tombstonesPurged: 0,
      failures: 0,
    });
  });
});
