import { compareHlc, type Hlc } from '@muslim-give/domain';
import type { SqlExecutor } from './executor.js';
import { ensureDevice, nextHlc, readInstallId } from './device.js';
import { openExecutor, type TestDb } from './test-support.js';

let executor: SqlExecutor;
let db: TestDb;
beforeEach(() => {
  ({ db, executor } = openExecutor());
});

const reading = (millis: number): Hlc => {
  const result = nextHlc(executor, millis);
  if (!result.ok) throw new Error(result.error.code);
  return result.value;
};

describe('ensureDevice', () => {
  it('keeps the first install ID, however often it is called', () => {
    ensureDevice(executor, 'install-one');
    ensureDevice(executor, 'install-two');
    expect(executor.all('select install_id from device').map((row) => row.install_id)).toEqual([
      'install-one',
    ]);
  });
});

describe('nextHlc (spec 7.2)', () => {
  it('has no clock before the device exists', () => {
    const result = nextHlc(executor, 1000);
    expect(result.ok).toBe(false);
    expect(result.ok ? '' : result.error.code).toBe('device.missing');
  });

  it('reads the wall clock and names the install', () => {
    ensureDevice(executor, 'install-one');
    expect(reading(1000)).toBe('000000000001000-00000-install-one');
  });

  it('counts up within one millisecond, and never goes back when the phone clock does', () => {
    ensureDevice(executor, 'install-one');
    const first = reading(5000);
    const second = reading(5000);
    const third = reading(4000);
    expect(compareHlc(second, first)).toBe(1);
    expect(compareHlc(third, second)).toBe(1);
    expect(third).toBe('000000000005000-00002-install-one');
  });

  it('saves the clock, so it carries on after a restart', () => {
    ensureDevice(executor, 'install-one');
    reading(5000);
    const rows = db.prepare('select hlc_millis, hlc_counter from device').all();
    expect(rows.map((row) => [row.hlc_millis, row.hlc_counter])).toEqual([[5000, 0]]);
  });

  it('reports an install ID the clock cannot carry, and saves nothing', () => {
    ensureDevice(executor, 'not valid!');
    const result = nextHlc(executor, 1000);
    expect(result.ok).toBe(false);
    expect(result.ok ? '' : result.error.code).toBe('hlc.invalid');
    const rows = db.prepare('select hlc_millis from device').all();
    expect(rows.map((row) => row.hlc_millis)).toEqual([0]);
  });
});

describe('readInstallId', () => {
  it('is null before the device exists, then the install ID', () => {
    expect(readInstallId(executor)).toBeNull();
    ensureDevice(executor, 'install-one');
    expect(readInstallId(executor)).toBe('install-one');
  });
});
