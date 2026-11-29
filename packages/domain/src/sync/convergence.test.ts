import * as fc from 'fast-check';
import { addMillis, parseInstant, type Instant } from '../dates/instant.js';
import { isNewer, makeHlc, parseHlc, receive, tick, type Hlc, type HlcState } from './hlc.js';
import { planPull, pullWindowStart } from './pull.js';

/**
 * Spec 8.8: two simulated devices make random interleaved edits, deletes and offline periods, and
 * afterwards both hold identical records with no live record lost.
 *
 * The sync engine is not built yet, so this drives the real pure rules (HLC clock, the pull apply
 * rule and the pull window) from a small in-memory model of the outbox, the server and the devices:
 * - a local write is stamped with `tick`; a pulled change that is applied advances the clock with `receive`
 * - a push is accepted only if its `_hlc` is greater than the stored one (security rule, spec 8.3)
 * - a rejected row is dropped and the remote copy comes back on the next pull (spec 8.3, step 4)
 * - a pull reads documents newer than the cursor minus the 60 second window (spec 8.4)
 * The oracle needs no model of its own: for each record the write with the greatest `_hlc` must win.
 * When the real engine exists, this model is replaced by it; the oracle and the generators stay.
 */

const DEVICES = ['dev-a', 'dev-b'] as const;
type Side = 0 | 1;
const RECORD_IDS = ['r0', 'r1', 'r2'] as const;
const START_MS = Date.UTC(2027, 0, 1);
const startInstant = parseInstant('2027-01-01T00:00:00.000Z');
if (!startInstant.ok) throw new Error('bad start instant in the simulation');
const START_INSTANT = startInstant.value;
const THREE_DAYS_MS = 3 * 86_400_000;
/** Server timestamps may trail the clock by less than the 60 second pull window. */
const MAX_SERVER_LAG_MS = 59_000;

interface Row {
  readonly id: string;
  readonly amount: number;
  readonly deleted: boolean;
  readonly hlc: Hlc;
}

type Op =
  | { readonly kind: 'edit'; readonly side: Side; readonly id: string; readonly amount: number }
  | { readonly kind: 'remove'; readonly side: Side; readonly id: string }
  | {
      readonly kind: 'sync';
      readonly side: Side;
      readonly ackLost: boolean;
      readonly pushFails: boolean;
      readonly serverLagMs: number;
    }
  | { readonly kind: 'network'; readonly side: Side; readonly online: boolean }
  | { readonly kind: 'time'; readonly advanceMs: number };

interface Scenario {
  /** How far device B's wall clock is from device A's: 0, 3 days fast or 3 days slow. */
  readonly skewMs: number;
  readonly ops: readonly Op[];
}

interface Stored {
  readonly row: Row;
  readonly serverTime: Instant;
}

interface Device {
  readonly deviceId: string;
  readonly skewMs: number;
  clock: HlcState;
  online: boolean;
  cursor: Instant | null;
  readonly local: Map<string, Row>;
  /** Unsent writes, at most one per record (outbox coalescing, spec 8.2). */
  readonly outbox: Map<string, Row>;
}

const instantAt = (millis: number): Instant => {
  const moved = addMillis(START_INSTANT, millis - START_MS);
  if (!moved.ok) throw new Error('bad instant in the simulation');
  return moved.value;
};

const hlcOf = (clock: HlcState, deviceId: string): Hlc => {
  const made = makeHlc(clock, deviceId);
  if (!made.ok) throw new Error('bad clock in the simulation');
  return made.value;
};

const partsOf = (hlc: string): HlcState => {
  const parsed = parseHlc(hlc);
  if (!parsed.ok) throw new Error('bad timestamp in the simulation');
  return parsed.value;
};

function run(scenario: Scenario): {
  readonly devices: readonly [Device, Device];
  readonly written: ReadonlyMap<string, readonly Row[]>;
  readonly server: ReadonlyMap<string, Stored>;
} {
  const server = new Map<string, Stored>();
  const written = new Map<string, Row[]>();
  let now = START_MS;
  const devices: [Device, Device] = [
    makeDevice(DEVICES[0], 0),
    makeDevice(DEVICES[1], scenario.skewMs),
  ];

  function makeDevice(deviceId: string, skewMs: number): Device {
    return {
      deviceId,
      skewMs,
      clock: { millis: 0, counter: 0 },
      online: true,
      cursor: null,
      local: new Map<string, Row>(),
      outbox: new Map<string, Row>(),
    };
  }

  function write(device: Device, id: string, fields: { amount: number; deleted: boolean }): void {
    device.clock = tick(device.clock, now + device.skewMs);
    const row: Row = { id, ...fields, hlc: hlcOf(device.clock, device.deviceId) };
    const held = device.local.get(id);
    // Causality: a change made after seeing a record always beats what was seen, whatever the clocks say.
    if (held !== undefined) expect(isNewer(row.hlc, held.hlc)).toBe(true);
    device.local.set(id, row);
    device.outbox.set(id, row);
    written.set(id, [...(written.get(id) ?? []), row]);
  }

  function push(device: Device, ackLost: boolean, serverLagMs: number): void {
    for (const [id, row] of [...device.outbox]) {
      const stored = server.get(id);
      const accepted = stored === undefined || isNewer(row.hlc, stored.row.hlc);
      if (accepted) server.set(id, { row, serverTime: instantAt(now - serverLagMs) });
      // Rejected rows are dropped (the server holds something newer); an accepted row whose
      // acknowledgement was lost stays queued and is offered again next time.
      if (!(accepted && ackLost)) device.outbox.delete(id);
    }
  }

  function pull(device: Device): void {
    const start = pullWindowStart(device.cursor);
    if (!start.ok) throw new Error('bad cursor in the simulation');
    const page = [...server.values()].filter(
      (stored) => start.value === null || stored.serverTime > start.value,
    );
    const held = new Map<string, Hlc>();
    for (const [id, row] of device.local) held.set(id, row.hlc);
    const plan = planPull(
      page.map((stored) => ({ id: stored.row.id, hlc: stored.row.hlc })),
      held,
    );
    for (const stored of page) {
      if (plan.apply.includes(stored.row.id)) {
        // A record on a device never goes back to an older version, even briefly.
        const before = device.local.get(stored.row.id);
        if (before !== undefined) expect(isNewer(stored.row.hlc, before.hlc)).toBe(true);
        device.local.set(stored.row.id, stored.row);
        device.clock = receive(device.clock, partsOf(stored.row.hlc), now + device.skewMs);
      }
      if (device.cursor === null || stored.serverTime > device.cursor) {
        device.cursor = stored.serverTime;
      }
    }
  }

  function sync(
    device: Device,
    faults: { ackLost: boolean; pushFails: boolean },
    serverLagMs: number,
  ): void {
    if (!device.online) return;
    // A failed push leaves the outbox alone but the pull still runs, so a pull can meet a local
    // change that is newer than the server's copy (the apply rule of spec 8.4).
    if (!faults.pushFails) push(device, faults.ackLost, serverLagMs);
    pull(device);
  }

  for (const op of scenario.ops) {
    if (op.kind === 'time') {
      now += op.advanceMs;
      continue;
    }
    const device = devices[op.side];
    if (op.kind === 'edit') write(device, op.id, { amount: op.amount, deleted: false });
    else if (op.kind === 'network') device.online = op.online;
    else if (op.kind === 'sync') sync(device, op, op.serverLagMs);
    else {
      const held = device.local.get(op.id);
      if (held !== undefined && !held.deleted) {
        write(device, op.id, { amount: held.amount, deleted: true });
      }
    }
  }

  // Everyone comes back online and syncs until quiet. Two rounds are enough: A's changes reach B in
  // B's first sync, and B's reach A in A's second.
  for (const device of devices) device.online = true;
  for (let round = 0; round < 2; round += 1) {
    for (const device of devices) sync(device, { ackLost: false, pushFails: false }, 0);
  }
  return { devices, written, server };
}

const side = fc.constantFrom<Side>(0, 1);
const recordId = fc.constantFrom(...RECORD_IDS);
const opArb: fc.Arbitrary<Op> = fc.oneof(
  fc.record({
    kind: fc.constant('edit' as const),
    side,
    id: recordId,
    amount: fc.integer({ min: 1, max: 99_999 }),
  }),
  fc.record({ kind: fc.constant('remove' as const), side, id: recordId }),
  fc.record({
    kind: fc.constant('sync' as const),
    side,
    ackLost: fc.boolean(),
    pushFails: fc.boolean(),
    serverLagMs: fc.integer({ min: 0, max: MAX_SERVER_LAG_MS }),
  }),
  fc.record({ kind: fc.constant('network' as const), side, online: fc.boolean() }),
  fc.record({
    kind: fc.constant('time' as const),
    advanceMs: fc.integer({ min: 0, max: 5 * 60_000 }),
  }),
);
const scenario: fc.Arbitrary<Scenario> = fc.record({
  skewMs: fc.constantFrom(0, THREE_DAYS_MS, -THREE_DAYS_MS),
  ops: fc.array(opArb, { maxLength: 80 }),
});

/** 100 runs locally, 10,000 in CI and nightly (spec 17): set `PROPERTY_RUNS`. */
const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
const numRuns = Number(env?.PROPERTY_RUNS ?? '100');

describe('two devices converge (spec 8.8)', () => {
  it('ends with identical records, and the newest write of every record wins', () => {
    fc.assert(
      fc.property(scenario, (input) => {
        const { devices, written, server } = run(input);
        const [a, b] = devices;
        expect(a.local.size).toBe(b.local.size);
        for (const [id, writes] of written) {
          const newest = [...writes].sort((x, y) => (x.hlc < y.hlc ? -1 : 1)).at(-1);
          expect(a.local.get(id)).toEqual(newest);
          expect(b.local.get(id)).toEqual(newest);
          expect(server.get(id)?.row).toEqual(newest);
        }
      }),
      { numRuns },
    );
  });

  it('never loses a record that was last edited rather than deleted', () => {
    fc.assert(
      fc.property(scenario, (input) => {
        const { devices, written } = run(input);
        for (const [id, writes] of written) {
          const newest = [...writes].sort((x, y) => (x.hlc < y.hlc ? -1 : 1)).at(-1);
          if (newest?.deleted !== false) continue;
          for (const device of devices) {
            expect(device.local.get(id)?.deleted).toBe(false);
            expect(device.local.get(id)?.amount).toBe(newest.amount);
          }
        }
      }),
      { numRuns },
    );
  });

  it('gives every write its own timestamp and leaves nothing queued once synced', () => {
    fc.assert(
      fc.property(scenario, (input) => {
        const { devices, written } = run(input);
        const stamps = [...written.values()].flat().map((row) => row.hlc);
        expect(new Set(stamps).size).toBe(stamps.length);
        for (const device of devices) expect(device.outbox.size).toBe(0);
      }),
      { numRuns },
    );
  });
});
