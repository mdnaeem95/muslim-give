import { addDays, type CivilDate } from '../dates/civil-date.js';
import { hijriEventOn, toHijri, type HijriAdjustment, type HijriEvent } from '../hijri/hijri.js';

export interface DatedEvent {
  readonly date: CivilDate;
  readonly event: HijriEvent;
}

/** The Islamic events falling on each day from `from` to `to`, both included. */
export function hijriEventsBetween(
  from: CivilDate,
  to: CivilDate,
  adjustment: HijriAdjustment,
): DatedEvent[] {
  const found: DatedEvent[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const hijri = toHijri(date, adjustment);
    const event = hijri === null ? null : hijriEventOn(hijri);
    if (event !== null) found.push({ date, event });
  }
  return found;
}
