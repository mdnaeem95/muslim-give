import {
  AUTH_LOOKUP_BATCH,
  chunk,
  hashUid,
  parseArguments,
  planDeletions,
  repeatDeletions,
  type RepeatDeletionsOptions,
  type RepeatDeletionsPorts,
} from './restore-deletions.js';

describe('hashUid', () => {
  it('is the first 16 characters of the SHA-256, as the audit log lines carry', () => {
    expect(hashUid('abc123')).toBe('6ca13d52ca70c883');
  });
});

describe('chunk', () => {
  it('splits a list into pieces of at most the size', () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunk([], 3)).toEqual([]);
  });
});

describe('parseArguments', () => {
  it('reads the project, the database and the two switches', () => {
    expect(parseArguments(['--project', 'p', '--database', 'restore-1'])).toEqual({
      ok: true,
      options: { project: 'p', database: 'restore-1', apply: false, allowMany: false },
    });
    expect(
      parseArguments(['--apply', '--database', 'restore-1', '--allow-many', '--project', 'p']),
    ).toEqual({
      ok: true,
      options: { project: 'p', database: 'restore-1', apply: true, allowMany: true },
    });
  });

  it('needs both the project and the database', () => {
    expect(parseArguments(['--project', 'p']).ok).toBe(false);
    expect(parseArguments(['--database', 'restore-1']).ok).toBe(false);
    expect(parseArguments([]).ok).toBe(false);
  });

  it('refuses the live database, however it is written', () => {
    for (const database of ['(default)', 'default']) {
      expect(parseArguments(['--project', 'p', '--database', database])).toEqual({
        ok: false,
        message: 'This never runs on the live (default) database, only on a restored copy.',
      });
    }
  });

  it('refuses a flag with no value, a flag followed by another flag, and an unknown flag', () => {
    expect(parseArguments(['--project', 'p', '--database'])).toMatchObject({ ok: false });
    expect(parseArguments(['--project', '--apply', '--database', 'x'])).toMatchObject({
      ok: false,
    });
    const unknown = parseArguments(['--project', 'p', '--database', 'x', '--force']);
    expect(unknown.ok).toBe(false);
    expect(unknown.ok ? '' : unknown.message).toContain('Unknown argument --force');
  });
});

describe('planDeletions', () => {
  it('deletes only the restored users with no account', () => {
    expect(planDeletions(['a', 'b', 'c'], new Set(['a', 'c', 'z']), false)).toEqual({
      ok: true,
      toDelete: ['b'],
      kept: 2,
    });
  });

  it('has nothing to do when every user still has an account', () => {
    expect(planDeletions(['a', 'b'], new Set(['a', 'b']), false)).toEqual({
      ok: true,
      toDelete: [],
      kept: 2,
    });
  });

  it('refuses an empty restore and an Auth lookup that found nobody', () => {
    expect(planDeletions([], new Set(['a']), true)).toEqual({
      ok: false,
      reason: 'nothing-restored',
    });
    expect(planDeletions(['a'], new Set(), true)).toEqual({
      ok: false,
      reason: 'no-accounts-found',
    });
  });

  it('refuses when more than half are gone unless told to go on, and allows exactly half', () => {
    const existing = new Set(['a']);
    expect(planDeletions(['a', 'b', 'c'], existing, false)).toEqual({
      ok: false,
      reason: 'too-many',
    });
    expect(planDeletions(['a', 'b', 'c'], existing, true)).toMatchObject({ ok: true });
    expect(planDeletions(['a', 'b'], existing, false)).toMatchObject({ ok: true });
  });
});

const OPTIONS: RepeatDeletionsOptions = {
  project: 'muslimgive-prod',
  database: 'restore-20261225',
  apply: false,
  allowMany: false,
};

function fakePorts(
  restored: string[],
  accounts: string[],
  failing: string[] = [],
): { ports: RepeatDeletionsPorts; lines: string[]; deleted: string[]; lookups: string[][] } {
  const lines: string[] = [];
  const deleted: string[] = [];
  const lookups: string[][] = [];
  const ports: RepeatDeletionsPorts = {
    listRestoredUids: () => Promise.resolve(restored),
    findExisting: (uids) => {
      lookups.push(uids);
      return Promise.resolve(uids.filter((uid) => accounts.includes(uid)));
    },
    deleteRestored: (uid) => {
      if (failing.includes(uid)) return Promise.reject(new Error('boom'));
      deleted.push(uid);
      return Promise.resolve();
    },
    report: (line) => {
      lines.push(line);
    },
  };
  return { ports, lines, deleted, lookups };
}

describe('repeatDeletions', () => {
  it('reports what it would delete, hashed, and deletes nothing without --apply', async () => {
    const { ports, lines, deleted } = fakePorts(['abc123', 'keep'], ['keep']);
    const outcome = await repeatDeletions(ports, OPTIONS);
    expect(outcome).toEqual({ refused: null, planned: 1, deleted: 0, failed: 0 });
    expect(deleted).toEqual([]);
    expect(lines).toContain('  to delete: 6ca13d52ca70c883');
    expect(lines.join('\n')).not.toContain('abc123');
    expect(lines.at(-1)).toBe('Dry run only. Run again with --apply to delete them.');
    expect(lines[0]).toContain('dry run');
  });

  it('deletes the users with no account when told to', async () => {
    const { ports, lines, deleted } = fakePorts(['a', 'b', 'k1', 'k2', 'k3'], ['k1', 'k2', 'k3']);
    const outcome = await repeatDeletions(ports, { ...OPTIONS, apply: true });
    expect(outcome).toEqual({ refused: null, planned: 2, deleted: 2, failed: 0 });
    expect(deleted).toEqual(['a', 'b']);
    expect(lines[0]).toContain('APPLY');
    expect(lines.at(-1)).toContain('Deleted 2, failed 0.');
  });

  it('finds nothing to do the second time', async () => {
    const { ports, lines } = fakePorts(['keep'], ['keep']);
    const outcome = await repeatDeletions(ports, { ...OPTIONS, apply: true });
    expect(outcome).toEqual({ refused: null, planned: 0, deleted: 0, failed: 0 });
    expect(lines.at(-1)).toContain('Deleted 0, failed 0.');
  });

  it('counts a failure, goes on with the rest and says to run it again', async () => {
    const { ports, lines, deleted } = fakePorts(
      ['a', 'b', 'k1', 'k2', 'k3'],
      ['k1', 'k2', 'k3'],
      ['a'],
    );
    const outcome = await repeatDeletions(ports, { ...OPTIONS, apply: true });
    expect(outcome).toEqual({ refused: null, planned: 2, deleted: 1, failed: 1 });
    expect(deleted).toEqual(['b']);
    expect(lines).toContain(`  FAILED: ${hashUid('a')}`);
    expect(lines.at(-1)).toContain('Run it again with --apply to retry');
  });

  it('looks accounts up in batches of 100 and says how far it has got every 25', async () => {
    const restored = Array.from({ length: 150 }, (_unused, index) => `user${String(index)}`);
    const accounts = restored.slice(0, 100);
    const { ports, lines, lookups } = fakePorts(restored, accounts);
    const outcome = await repeatDeletions(ports, { ...OPTIONS, apply: true, allowMany: true });
    expect(lookups.map((batch) => batch.length)).toEqual([AUTH_LOOKUP_BATCH, 50]);
    expect(outcome).toMatchObject({ planned: 50, deleted: 50 });
    expect(lines).toContain('  25 of 50 done');
    expect(lines).toContain('  50 of 50 done');
  });

  it('refuses, and changes nothing, when the numbers look wrong', async () => {
    const wrongDatabase = fakePorts([], ['a']);
    expect(await repeatDeletions(wrongDatabase.ports, { ...OPTIONS, apply: true })).toEqual({
      refused: 'nothing-restored',
      planned: 0,
      deleted: 0,
      failed: 0,
    });
    const wrongProject = fakePorts(['a', 'b'], []);
    expect(await repeatDeletions(wrongProject.ports, { ...OPTIONS, apply: true })).toMatchObject({
      refused: 'no-accounts-found',
    });
    const tooMany = fakePorts(['a', 'b', 'c'], ['a']);
    expect(await repeatDeletions(tooMany.ports, { ...OPTIONS, apply: true })).toMatchObject({
      refused: 'too-many',
    });
    for (const run of [wrongDatabase, wrongProject, tooMany]) expect(run.deleted).toEqual([]);
    expect(tooMany.lines.at(-1)).toContain('--allow-many');
  });
});
