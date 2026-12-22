import { BUNDLED_ITEM_IDS } from './bundled-item-ids.js';
import {
  CHECKLIST,
  ITEM_LIMITS,
  REVIEW_WAIT_MS,
  checkItems,
  publishReferenceList,
  rollbackReferenceList,
  roleOf,
  saveReferenceDraft,
  type Commit,
  type Draft,
  type Published,
  type ReferenceAdminPorts,
  type ReferenceItem,
} from './reference-admin.js';

const NOW = 1_800_000_000_000;
const item = (id: string, name = id, active = true): ReferenceItem => ({ id, name, active });
const reviewer = { uid: 'u1', role: 'reviewer', secondFactor: true };
const editor = { uid: 'u2', role: 'editor', secondFactor: true };
const confirmations = [...CHECKLIST];

interface Setup {
  readonly published?: Published | null;
  readonly draft?: Draft | null;
  readonly history?: Readonly<Record<number, readonly ReferenceItem[]>>;
  readonly commitAnswer?: boolean;
  readonly fail?: 'read' | 'write' | 'commit';
}

function harness(setup: Setup = {}): {
  ports: ReferenceAdminPorts;
  commits: Commit[];
  drafts: Draft[];
} {
  const commits: Commit[] = [];
  const drafts: Draft[] = [];
  const boom = (): Promise<never> => Promise.reject(new Error('down'));
  const ports: ReferenceAdminPorts = {
    readPublished: () =>
      setup.fail === 'read' ? boom() : Promise.resolve(setup.published ?? null),
    readDraft: () => Promise.resolve(setup.draft ?? null),
    writeDraft: (_id, draft) => {
      if (setup.fail === 'write') return boom();
      drafts.push(draft);
      return Promise.resolve();
    },
    readHistory: (_id, version) => Promise.resolve(setup.history?.[version] ?? null),
    commit: (change) => {
      if (setup.fail === 'commit') return boom();
      commits.push(change);
      return Promise.resolve(setup.commitAnswer ?? true);
    },
    hash: (uid) => `h(${uid})`,
  };
  return { ports, commits, drafts };
}

const old = (version: number, ...items: ReferenceItem[]): Published => ({ version, items });
const draftOf = (items: unknown, ageMs = REVIEW_WAIT_MS): Draft => ({
  items,
  enteredBy: 'h(u2)',
  enteredAtMillis: NOW - ageMs,
});
const publish = (
  ports: ReferenceAdminPorts,
  data: unknown = { listId: 'mosques-MY', confirmations },
) => publishReferenceList(ports, reviewer, NOW, data);

describe('who may change a list (spec 12.7)', () => {
  it('knows the two staff roles and nothing else', () => {
    expect(roleOf('editor')).toBe('editor');
    expect(roleOf('reviewer')).toBe('reviewer');
    expect(roleOf('admin')).toBeNull();
    expect(roleOf(undefined)).toBeNull();
  });

  it('refuses a caller who is not signed in, or not staff, for every function', async () => {
    const { ports } = harness();
    const data = { listId: 'mosques-MY', items: [], confirmations, toVersion: 2 };
    for (const run of [saveReferenceDraft, publishReferenceList, rollbackReferenceList]) {
      expect(await run(ports, null, NOW, data)).toEqual({
        ok: false,
        failure: 'unauthenticated',
        reason: 'sign-in-needed',
      });
      expect(
        await run(ports, { uid: 'x', role: undefined, secondFactor: true }, NOW, data),
      ).toEqual({
        ok: false,
        failure: 'permission-denied',
        reason: 'not-allowed',
      });
    }
  });

  it('refuses staff who signed in without a second factor, for every function', async () => {
    const { ports, drafts, commits } = harness({ draft: draftOf([item('a')]) });
    const data = { listId: 'mosques-MY', items: [item('a')], confirmations, toVersion: 2 };
    const password = { ...reviewer, secondFactor: false };
    for (const run of [saveReferenceDraft, publishReferenceList, rollbackReferenceList]) {
      expect(await run(ports, password, NOW, data)).toEqual({
        ok: false,
        failure: 'permission-denied',
        reason: 'second-factor-needed',
      });
    }
    expect(drafts).toEqual([]);
    expect(commits).toEqual([]);
  });

  it('lets an editor save a draft but not publish or roll back', async () => {
    const { ports, drafts } = harness();
    const data = { listId: 'mosques-MY', items: [item('a')], confirmations, toVersion: 2 };
    expect((await saveReferenceDraft(ports, editor, NOW, data)).ok).toBe(true);
    expect(drafts).toHaveLength(1);
    expect((await publishReferenceList(ports, editor, NOW, data)).ok).toBe(false);
    expect((await rollbackReferenceList(ports, editor, NOW, data)).ok).toBe(false);
  });
});

describe('checking the items', () => {
  const reason = (raw: unknown): unknown => checkItems(raw);

  it('takes good items and trims names', () => {
    expect(checkItems([{ id: 'a', name: ' A ', active: false }])).toEqual([item('a', 'A', false)]);
  });

  it('gives the reason for a bad list', () => {
    expect(reason('x')).toBe('items-not-a-list');
    expect(reason(new Array(ITEM_LIMITS.items + 1).fill(item('a')))).toBe('too-many-items');
    expect(reason([null])).toBe('item-not-an-object');
    expect(reason([[]])).toBe('item-not-an-object');
    expect(reason([{ id: '', name: 'A', active: true }])).toBe('item-id');
    expect(reason([{ id: 1, name: 'A', active: true }])).toBe('item-id');
    expect(reason([{ id: 'x'.repeat(101), name: 'A', active: true }])).toBe('item-id');
    expect(reason([{ id: 'a', name: ' ', active: true }])).toBe('item-name');
    expect(reason([{ id: 'a', name: 3, active: true }])).toBe('item-name');
    expect(reason([{ id: 'a', name: 'x'.repeat(121), active: true }])).toBe('item-name');
    expect(reason([{ id: 'a', name: 'A', active: 'yes' }])).toBe('item-active');
    expect(reason([item('a'), item('a')])).toBe('item-id-repeated');
  });
});

describe('saving a draft', () => {
  const save = (ports: ReferenceAdminPorts, data: unknown) =>
    saveReferenceDraft(ports, reviewer, NOW, data);

  it('keeps the draft with who entered it and when, and publishes nothing', async () => {
    const { ports, drafts, commits } = harness({ published: old(2, item('a')) });
    const result = await save(ports, { listId: 'mosques-MY', items: [item('a'), item('b')] });
    expect(result).toEqual({ ok: true, version: null });
    expect(drafts).toEqual([
      { items: [item('a'), item('b')], enteredBy: 'h(u1)', enteredAtMillis: NOW },
    ]);
    expect(commits).toEqual([]);
  });

  it('refuses a list id that is not one of ours, or no data at all', async () => {
    const { ports } = harness();
    for (const data of [
      null,
      'x',
      [],
      {},
      { listId: 3 },
      { listId: 'mosques-sg' },
      { listId: '../x' },
    ]) {
      expect(await save(ports, data)).toEqual({
        ok: false,
        failure: 'invalid-argument',
        reason: 'list-id',
      });
    }
    expect((await save(ports, { listId: 'mosques-ID-symbolic', items: [] })).ok).toBe(true);
    expect((await save(ports, { listId: 'charities-MY', items: [] })).ok).toBe(true);
  });

  it('refuses bad items with the reason', async () => {
    const { ports, drafts } = harness();
    expect(await save(ports, { listId: 'mosques-MY', items: 'x' })).toEqual({
      ok: false,
      failure: 'invalid-argument',
      reason: 'items-not-a-list',
    });
    expect(drafts).toEqual([]);
  });

  it('before the first publish, keeps every item the app ships (retire it instead)', async () => {
    const { ports, drafts } = harness();
    const shipped = BUNDLED_ITEM_IDS['mosques-SG'] ?? [];
    expect(shipped.length).toBeGreaterThan(60);
    const all = shipped.map((id) => item(id));
    expect(await save(ports, { listId: 'mosques-SG', items: all.slice(1) })).toEqual({
      ok: false,
      failure: 'failed-precondition',
      reason: 'item-removed',
    });
    expect(drafts).toEqual([]);
    const retired = all.map((one, index) => (index === 0 ? item(one.id, one.name, false) : one));
    expect((await save(ports, { listId: 'mosques-SG', items: [...retired, item('new')] })).ok).toBe(
      true,
    );
  });

  it('refuses a draft that drops an item the published list has (retire it instead)', async () => {
    const { ports } = harness({ published: old(2, item('a'), item('b')) });
    expect(await save(ports, { listId: 'mosques-MY', items: [item('a')] })).toEqual({
      ok: false,
      failure: 'failed-precondition',
      reason: 'item-removed',
    });
    expect(
      (await save(ports, { listId: 'mosques-MY', items: [item('a'), item('b', 'B', false)] })).ok,
    ).toBe(true);
  });

  it('answers internal when the store fails', async () => {
    for (const fail of ['read', 'write'] as const) {
      const { ports } = harness({ fail });
      expect(await save(ports, { listId: 'mosques-MY', items: [] })).toEqual({
        ok: false,
        failure: 'internal',
        reason: 'unavailable',
      });
    }
  });
});

describe('publishing a draft (D-07, one person, two steps)', () => {
  it('publishes the first list as version 2, after the bundled version 1', async () => {
    const { ports, commits } = harness({ draft: draftOf([item('a')]) });
    expect(await publish(ports)).toEqual({ ok: true, version: 2 });
    expect(commits).toEqual([
      {
        listId: 'mosques-MY',
        expectedVersion: null,
        version: 2,
        items: [item('a')],
        event: 'publish',
        fromVersion: null,
        actor: 'h(u1)',
        draftBy: 'h(u2)',
        nowMillis: NOW,
      },
    ]);
  });

  it('publishes one version higher than the published one, against that version', async () => {
    const { ports, commits } = harness({
      published: old(4, item('a')),
      draft: draftOf([item('a'), item('b')]),
    });
    expect(await publish(ports)).toEqual({ ok: true, version: 5 });
    expect(commits[0]?.expectedVersion).toBe(4);
  });

  it('refuses without every point of the checklist', async () => {
    const { ports, commits } = harness({ draft: draftOf([item('a')]) });
    const checklist = { ok: false, failure: 'invalid-argument', reason: 'checklist' };
    expect(await publish(ports, { listId: 'mosques-MY' })).toEqual(checklist);
    expect(await publish(ports, { listId: 'mosques-MY', confirmations: 'all' })).toEqual(checklist);
    expect(
      await publish(ports, { listId: 'mosques-MY', confirmations: CHECKLIST.slice(1) }),
    ).toEqual(checklist);
    expect(commits).toEqual([]);
  });

  it('refuses a bad list id', async () => {
    const { ports } = harness();
    expect(await publish(ports, { listId: 'x' })).toMatchObject({ reason: 'list-id' });
  });

  it('refuses with no draft, and until the waiting period has passed', async () => {
    expect(await publish(harness().ports)).toEqual({
      ok: false,
      failure: 'failed-precondition',
      reason: 'no-draft',
    });
    const early = harness({ draft: draftOf([item('a')], REVIEW_WAIT_MS - 1) });
    expect(await publish(early.ports)).toEqual({
      ok: false,
      failure: 'failed-precondition',
      reason: 'too-early',
    });
    expect(early.commits).toEqual([]);
  });

  it('refuses a first publish of a draft that has since been found to drop a shipped item', async () => {
    const shipped = (BUNDLED_ITEM_IDS['charities-SG'] ?? []).map((id) => item(id));
    const draft = harness({ draft: draftOf(shipped.slice(1)) });
    expect(await publish(draft.ports, { listId: 'charities-SG', confirmations })).toMatchObject({
      reason: 'item-removed',
    });
    expect(draft.commits).toEqual([]);
  });

  it('refuses a draft that is no longer valid, or that now drops a published item', async () => {
    expect(await publish(harness({ draft: draftOf('broken') }).ports)).toMatchObject({
      reason: 'draft-invalid',
    });
    const moved = harness({ published: old(3, item('a'), item('z')), draft: draftOf([item('a')]) });
    expect(await publish(moved.ports)).toMatchObject({ reason: 'item-removed' });
    expect(moved.commits).toEqual([]);
  });

  it('answers aborted when the list changed while publishing, and internal on a failure', async () => {
    const changed = harness({ draft: draftOf([item('a')]), commitAnswer: false });
    expect(await publish(changed.ports)).toEqual({
      ok: false,
      failure: 'aborted',
      reason: 'list-changed',
    });
    const down = harness({ draft: draftOf([item('a')]), fail: 'commit' });
    expect(await publish(down.ports)).toMatchObject({ failure: 'internal' });
  });
});

describe('rolling back (the way out of a bad publish)', () => {
  const rollback = (ports: ReferenceAdminPorts, data: unknown) =>
    rollbackReferenceList(ports, reviewer, NOW, data);
  const setup = {
    published: old(5, item('c')),
    history: { 3: [item('a'), item('b')] },
  };

  it('publishes the earlier items as a new, higher version with no draft or wait', async () => {
    const { ports, commits } = harness(setup);
    expect(await rollback(ports, { listId: 'mosques-MY', toVersion: 3 })).toEqual({
      ok: true,
      version: 6,
    });
    expect(commits).toEqual([
      {
        listId: 'mosques-MY',
        expectedVersion: 5,
        version: 6,
        items: [item('a'), item('b')],
        event: 'rollback',
        fromVersion: 3,
        actor: 'h(u1)',
        draftBy: null,
        nowMillis: NOW,
      },
    ]);
  });

  it('refuses a version that is not a version we published, or is not earlier', async () => {
    const { ports, commits } = harness(setup);
    const bad = { ok: false, failure: 'invalid-argument', reason: 'to-version' };
    for (const toVersion of [undefined, '3', 2.5, 1, 5, 6]) {
      expect(await rollback(ports, { listId: 'mosques-MY', toVersion })).toEqual(bad);
    }
    expect(await rollback(ports, { listId: 'mosques-MY', toVersion: 4 })).toEqual({
      ok: false,
      failure: 'failed-precondition',
      reason: 'no-such-version',
    });
    expect(await rollback(ports, { listId: 'nope', toVersion: 3 })).toMatchObject({
      reason: 'list-id',
    });
    expect(commits).toEqual([]);
  });

  it('refuses when nothing was published yet', async () => {
    expect(await rollback(harness().ports, { listId: 'mosques-MY', toVersion: 2 })).toEqual({
      ok: false,
      failure: 'failed-precondition',
      reason: 'nothing-published',
    });
  });

  it('answers aborted when the list changed, and internal on a failure', async () => {
    const changed = harness({ ...setup, commitAnswer: false });
    expect(await rollback(changed.ports, { listId: 'mosques-MY', toVersion: 3 })).toMatchObject({
      failure: 'aborted',
    });
    const down = harness({ ...setup, fail: 'commit' });
    expect(await rollback(down.ports, { listId: 'mosques-MY', toVersion: 3 })).toMatchObject({
      failure: 'internal',
    });
  });
});
