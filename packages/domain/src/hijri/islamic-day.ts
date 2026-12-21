import type { CivilDate } from '../dates/civil-date.js';
import {
  hijriEventOn,
  toHijri,
  upcomingEvent,
  type HijriAdjustment,
  type HijriDate,
  type HijriEvent,
} from './hijri.js';

/** R-HIJ-03: what the special-day card on the Dashboard says today. */
export type SpecialDay =
  | {
      readonly kind: 'event';
      readonly event: HijriEvent;
      /**
       * Spec 10.9: the dates the local authority announces (Ramadan, both Eids, Arafah) are
       * "expected" until an official date is known. No official dates exist in the app yet, so
       * they are always expected here.
       */
      readonly expected: boolean;
    }
  | {
      readonly kind: 'ramadan';
      /** Ramadan day number, 2 to 30. Day 1 is the "First day of Ramadan" event. */
      readonly day: number;
      /** Days 21 onward: the card speaks of Laylatul Qadr and presets that occasion. */
      readonly laylatulQadr: boolean;
      /** The occasion the card's "Log a donation" presets. */
      readonly occasion: 'ramadan' | 'laylatul_qadr';
    };

export interface IslamicDay {
  /** Null outside the table, so the app shows no Hijri date rather than a wrong one (R-HIJ-06). */
  readonly hijri: HijriDate | null;
  readonly special: SpecialDay | null;
  /** R-HIJ-04: the nearest event 1 to 14 days ahead; the greeting shows it only when no card does. */
  readonly upcoming: {
    readonly event: HijriEvent;
    readonly inDays: number;
    readonly expected: boolean;
  } | null;
}

/** The first night the card speaks of Laylatul Qadr (R-HIJ-03). */
const LAYLATUL_QADR_FROM_DAY = 21;
const RAMADAN = 9;

/** Everything the Dashboard needs to say about today's Islamic date (R-HIJ-02 to R-HIJ-04). */
export function islamicDay(today: CivilDate, adjustment: HijriAdjustment): IslamicDay {
  const hijri = toHijri(today, adjustment);
  const next = upcomingEvent(today, adjustment);
  return {
    hijri,
    special: hijri === null ? null : specialDay(hijri),
    upcoming:
      next === null
        ? null
        : { event: next.event, inDays: next.inDays, expected: next.event.officiallyAnnounced },
  };
}

function specialDay(hijri: HijriDate): SpecialDay | null {
  const event = hijriEventOn(hijri);
  if (event !== null) return { kind: 'event', event, expected: event.officiallyAnnounced };
  if (hijri.month !== RAMADAN) return null;
  const laylatulQadr = hijri.day >= LAYLATUL_QADR_FROM_DAY;
  return {
    kind: 'ramadan',
    day: hijri.day,
    laylatulQadr,
    occasion: laylatulQadr ? 'laylatul_qadr' : 'ramadan',
  };
}
