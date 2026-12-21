import {
  HIJRI_ADJUSTMENTS,
  OCCASIONS,
  type HijriAdjustment,
  type IslamicDay,
  type Occasion,
} from '@muslim-give/domain';
import type { ChoiceOption } from '../ui/choice';
import type { Tell } from './dashboard-view';
import { pick } from './log-view';

/** What the special-day card on the Dashboard shows (R-HIJ-03). */
export interface SpecialCard {
  readonly title: string;
  readonly body: string;
  /** Spec 10.9: shown under dates the local authority has not announced yet. */
  readonly expectedNote: string | null;
  /** The occasion "Log a donation" opens the Log with. */
  readonly occasion: Occasion;
}

/** Spec 10.9: MUIS is named for Singapore; anywhere else it is the local authority. */
export function authorityFor(countryCode: string, tell: Tell): string {
  return countryCode === 'SG' ? tell('islamic.authority.sg') : tell('islamic.authority.other');
}

/** The special-day card for today, or null on an ordinary day. */
export function specialCard(day: IslamicDay, countryCode: string, tell: Tell): SpecialCard | null {
  const { special } = day;
  if (special === null) return null;
  if (special.kind === 'event') {
    return {
      title: tell('islamic.today', { name: special.event.name }),
      body: tell('islamic.today.body'),
      expectedNote: special.expected
        ? tell('islamic.expected', { authority: authorityFor(countryCode, tell) })
        : null,
      occasion: special.event.code as Occasion,
    };
  }
  return {
    title: tell('islamic.ramadan.day', { day: special.day }),
    body: tell(special.laylatulQadr ? 'islamic.laylatul_qadr' : 'islamic.ramadan.body'),
    expectedNote: null,
    occasion: special.occasion,
  };
}

/**
 * Spec 10.3: "· {event} expected in {n} days" under the date, only when no card is showing and an
 * event is within 14 days. Dates nobody announces carry no "expected".
 */
export function upcomingLine(day: IslamicDay, tell: Tell): string | null {
  if (day.special !== null || day.upcoming === null) return null;
  const { event, inDays, expected } = day.upcoming;
  return tell(expected ? 'islamic.upcoming.expected' : 'islamic.upcoming', {
    name: event.name,
    days: tell(inDays === 1 ? 'islamic.days.one' : 'islamic.days.other', { count: inDays }),
  });
}

/** The Profile choices for the Islamic date adjustment, as chip options. */
export function adjustmentOptions(tell: Tell): ChoiceOption<string>[] {
  return HIJRI_ADJUSTMENTS.map((adjustment) => ({
    value: String(adjustment),
    label: tell(
      adjustment < 0
        ? 'profile.hijri.earlier'
        : adjustment > 0
          ? 'profile.hijri.later'
          : 'profile.hijri.none',
    ),
  }));
}

/** The adjustment a chip's value stands for, or undefined if it is not one of them. */
export function adjustmentFrom(value: string): HijriAdjustment | undefined {
  return HIJRI_ADJUSTMENTS.find((adjustment) => String(adjustment) === value);
}

/**
 * The occasion in a route parameter (the special-day card opens the Log with one). A list takes
 * its first entry; anything that is not an occasion is ignored.
 */
export function occasionFromParam(
  param: string | readonly string[] | undefined,
): Occasion | undefined {
  const first = typeof param === 'string' || param === undefined ? param : param[0];
  return first === undefined ? undefined : pick(OCCASIONS, first);
}
