import { DEFAULT_NOTIFICATION_SETTINGS } from '@muslim-give/domain';
import type { ChoiceOption } from '../ui/choice';

/** Spec 10.7, R-FRI-04: the time of day the Friday note comes, 11:00 unless the person chooses. */
export const FRIDAY_DEFAULT_MINUTES = DEFAULT_NOTIFICATION_SETTINGS.fridayMinutes;

/** The times offered, in minutes after midnight: every two hours from 07:00 to 19:00, and 11:00. */
export const FRIDAY_TIMES: readonly number[] = [7, 9, 11, 13, 15, 17, 19].map((hour) => hour * 60);

/** 11:00 is 660: "11:00 am". Times on the hour only, as that is all that is offered. */
export function fridayTimeLabel(minutes: number): string {
  const hour = Math.floor(minutes / 60);
  const twelve = hour % 12 === 0 ? 12 : hour % 12;
  return `${String(twelve)}:00 ${hour < 12 ? 'am' : 'pm'}`;
}

/**
 * The time kept on this phone, or the default when nothing is kept or what is kept is not one of
 * the times offered (an old or damaged value must not move the reminder to a strange hour).
 */
export function fridayMinutesFrom(stored: string | null): number {
  const minutes = Number(stored);
  return FRIDAY_TIMES.includes(minutes) ? minutes : FRIDAY_DEFAULT_MINUTES;
}

/** The Profile choices for the Friday time, as chip options. */
export function fridayTimeOptions(): ChoiceOption<string>[] {
  return FRIDAY_TIMES.map((minutes) => ({
    value: String(minutes),
    label: fridayTimeLabel(minutes),
  }));
}

/** The time a chip's value stands for, or undefined if it is not one of the times offered. */
export function fridayMinutesOfChip(value: string): number | undefined {
  const minutes = Number(value);
  return FRIDAY_TIMES.includes(minutes) ? minutes : undefined;
}
