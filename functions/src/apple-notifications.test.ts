import {
  PAYLOAD_MAX,
  handleAppleNotification,
  readPayload,
  type NotificationAudit,
  type NotificationPorts,
} from './apple-notifications.js';

describe('readPayload', () => {
  it("reads the payload string of Apple's POST body", () => {
    expect(readPayload({ payload: 'a.b.c' })).toBe('a.b.c');
  });

  it('refuses everything else', () => {
    expect(readPayload(null)).toBeNull();
    expect(readPayload('a.b.c')).toBeNull();
    expect(readPayload({})).toBeNull();
    expect(readPayload({ payload: 5 })).toBeNull();
    expect(readPayload({ payload: '' })).toBeNull();
    expect(readPayload({ payload: 'x'.repeat(PAYLOAD_MAX + 1) })).toBeNull();
  });
});

const events = (value: unknown): Record<string, unknown> => ({
  events: typeof value === 'string' ? value : JSON.stringify(value),
});

interface Harness {
  readonly ports: NotificationPorts;
  readonly calls: string[];
  readonly audits: NotificationAudit[];
}

function harness(over: {
  claims?: Record<string, unknown> | null | Error;
  uid?: string | null | Error;
  remove?: Error;
}): Harness {
  const calls: string[] = [];
  const audits: NotificationAudit[] = [];
  const claims =
    over.claims === undefined ? events({ type: 'consent-revoked', sub: 'apple-sub' }) : over.claims;
  const uid = over.uid === undefined ? 'uid-1' : over.uid;
  const ports: NotificationPorts = {
    verify: (jwt) => {
      calls.push(`verify ${jwt}`);
      return claims instanceof Error ? Promise.reject(claims) : Promise.resolve(claims);
    },
    uidForSubject: (sub) => {
      calls.push(`find ${sub}`);
      return uid instanceof Error ? Promise.reject(uid) : Promise.resolve(uid);
    },
    remove: (id) => {
      calls.push(`remove ${id}`);
      return over.remove === undefined ? Promise.resolve() : Promise.reject(over.remove);
    },
    hash: (id) => `hash(${id})`,
    audit: (entry) => audits.push(entry),
  };
  return { ports, calls, audits };
}

const body = { payload: 'a.b.c' };

describe('handleAppleNotification', () => {
  it.each(['consent-revoked', 'account-delete'])(
    'removes the stored token on %s and logs it',
    async (type: string) => {
      const h = harness({ claims: events({ type, sub: 'apple-sub' }) });
      expect(await handleAppleNotification(h.ports, body)).toBe(200);
      expect(h.calls).toEqual(['verify a.b.c', 'find apple-sub', 'remove uid-1']);
      expect(h.audits).toEqual([
        { event: 'appleNotification', type, uidHash: 'hash(uid-1)', outcome: 'token_removed' },
      ]);
    },
  );

  it('answers 200 and does nothing for a person we do not know', async () => {
    const h = harness({ uid: null });
    expect(await handleAppleNotification(h.ports, body)).toBe(200);
    expect(h.calls).toEqual(['verify a.b.c', 'find apple-sub']);
    expect(h.audits).toEqual([
      { event: 'appleNotification', type: 'consent-revoked', uidHash: null, outcome: 'no_user' },
    ]);
  });

  it('ignores the events it does not act on, naming only the ones it knows', async () => {
    const email = harness({ claims: events({ type: 'email-disabled', sub: 's' }) });
    const odd = harness({ claims: events({ type: 'something-new', sub: 's' }) });
    expect(await handleAppleNotification(email.ports, body)).toBe(200);
    expect(await handleAppleNotification(odd.ports, body)).toBe(200);
    expect(email.calls).toEqual(['verify a.b.c']);
    expect(email.audits[0]).toEqual({
      event: 'appleNotification',
      type: 'email-disabled',
      uidHash: null,
      outcome: 'ignored',
    });
    expect(odd.audits[0]?.type).toBe('other');
  });

  it('answers 400 for anything that is not a valid Apple notification', async () => {
    const notSigned = harness({ claims: null });
    expect(await handleAppleNotification(notSigned.ports, body)).toBe(400);
    expect(await handleAppleNotification(notSigned.ports, { nope: 1 })).toBe(400);
    for (const claims of [
      {},
      events('not json'),
      events(5),
      events(null),
      events({ type: 5, sub: 's' }),
      events({ type: 'consent-revoked' }),
    ]) {
      const h = harness({ claims });
      expect(await handleAppleNotification(h.ports, body)).toBe(400);
      expect(h.calls).toEqual(['verify a.b.c']);
    }
  });

  it('answers 500, so Apple tries again, when a step breaks', async () => {
    const verify = harness({ claims: new Error('keys down') });
    const find = harness({ uid: new Error('boom uid-1') });
    const remove = harness({ remove: new Error('boom') });
    expect(await handleAppleNotification(verify.ports, body)).toBe(500);
    expect(await handleAppleNotification(find.ports, body)).toBe(500);
    expect(await handleAppleNotification(remove.ports, body)).toBe(500);
    expect(find.audits[0]?.outcome).toBe('failed');
    expect(find.audits[0]?.uidHash).toBeNull();
    expect(remove.audits[0]?.uidHash).toBe('hash(uid-1)');
    expect(JSON.stringify([find.audits, remove.audits])).not.toContain('boom');
  });
});
