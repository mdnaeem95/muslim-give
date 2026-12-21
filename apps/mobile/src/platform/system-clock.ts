import { parseInstant, type Instant } from '@muslim-give/domain';
import type { LocalDay } from '../lib/clock';

/** The one file that reads the system clock (spec 6.2). Everything else asks the Clock. */
export function readSystemDay(): LocalDay {
  const now = new Date();
  return { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() };
}

/** Minutes since local midnight, for the notification plan (spec 11.3). */
export function readSystemMinutes(): number {
  const now = new Date();
  return now.getHours() * 60 + now.getMinutes();
}

/** A local date and time of day, in the phone's own time zone (month 1 to 12), for a notification. */
export function localMoment(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
): Date {
  return new Date(year, month - 1, day, hour, minute);
}

/** Milliseconds from now to the next local midnight, when "today" changes. */
export function millisUntilLocalMidnight(): number {
  const now = new Date();
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return midnight.getTime() - now.getTime();
}

/** The current instant, for audit timestamps such as when a migration ran. */
export function readSystemInstant(): Instant {
  const parsed = parseInstant(new Date().toISOString());
  if (!parsed.ok) throw new Error('clock.invalid_instant');
  return parsed.value;
}

/** Milliseconds since 1970 now, for the change clock and time-ordered IDs (spec 7.2). */
export function readSystemMillis(): number {
  return Date.now();
}
