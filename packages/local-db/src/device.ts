import {
  err,
  makeHlc,
  ok,
  parseHlc,
  receive,
  tick,
  type AppError,
  type Hlc,
  type Result,
} from '@muslim-give/domain';
import type { SqlExecutor } from './executor.js';
import { text, whole } from './row.js';

/**
 * Records this install's identity once. Later calls change nothing, so the install ID and the
 * clock survive restarts.
 */
export function ensureDevice(db: SqlExecutor, installId: string): void {
  db.run("insert or ignore into device (id, install_id) values ('device', ?)", [installId]);
}

/**
 * The clock reading for a local change (spec 7.2): strictly later than the last one this install
 * made, even if the phone's clock went backwards. The new state is saved before it is returned.
 */
export function nextHlc(db: SqlExecutor, wallMillis: number): Result<Hlc, AppError> {
  return db.transaction(() => {
    const [row] = db.all(
      "select install_id, hlc_millis, hlc_counter from device where id = 'device'",
    );
    if (row === undefined) return err({ code: 'device.missing' });
    const state = tick(
      { millis: whole(row.hlc_millis), counter: whole(row.hlc_counter) },
      wallMillis,
    );
    const hlc = makeHlc(state, text(row.install_id));
    if (!hlc.ok) return hlc;
    db.run("update device set hlc_millis = ?, hlc_counter = ? where id = 'device'", [
      state.millis,
      state.counter,
    ]);
    return hlc;
  });
}

/** This install's ID (the `_deviceId` of every upload), or null before the device exists. */
export function readInstallId(db: SqlExecutor): string | null {
  const [row] = db.all("select install_id from device where id = 'device'");
  return row === undefined ? null : text(row.install_id);
}

/**
 * Moves this install's clock past a timestamp seen on another device, so a change made here next
 * is later than anything already pulled, even when the other phone's clock runs days ahead
 * (spec 7.2, 8.8).
 */
export function observeHlc(
  db: SqlExecutor,
  remote: Hlc,
  wallMillis: number,
): Result<void, AppError> {
  const parsed = parseHlc(remote);
  if (!parsed.ok) return parsed;
  return db.transaction(() => {
    const [row] = db.all("select hlc_millis, hlc_counter from device where id = 'device'");
    if (row === undefined) return err({ code: 'device.missing' });
    const state = receive(
      { millis: whole(row.hlc_millis), counter: whole(row.hlc_counter) },
      { millis: parsed.value.millis, counter: parsed.value.counter },
      wallMillis,
    );
    db.run("update device set hlc_millis = ?, hlc_counter = ? where id = 'device'", [
      state.millis,
      state.counter,
    ]);
    return ok(undefined);
  });
}
