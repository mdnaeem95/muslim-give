import { addDays, type CivilDate } from '../dates/civil-date.js';
import {
  hijriEventOn,
  hijriOn,
  type HijriAdjustment,
  type HijriEvent,
  type OfficialMonthStart,
} from '../hijri/hijri.js';

export interface DatedEvent {
  readonly date: CivilDate;
  readonly event: HijriEvent;
  /** The event's month start is announced, so its notification does not say "expected". */
  readonly official: boolean;
}

/** The Islamic events falling on each day from `from` to `to`, both included. */
export function hijriEventsBetween(
  from: CivilDate,
  to: CivilDate,
  adjustment: HijriAdjustment,
  official: readonly OfficialMonthStart[] = [],
): DatedEvent[] {
  const found: DatedEvent[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const day = hijriOn(date, adjustment, official);
    const event = day === null ? null : hijriEventOn(day.hijri);
    if (day !== null && event !== null) found.push({ date, event, official: day.official });
  }
  return found;
}
