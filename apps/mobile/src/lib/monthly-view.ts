import type { CivilDate, MonthKey } from '@muslim-give/domain';
import type { StoredDonation } from '@muslim-give/local-db';
import { monthNameKey, type Tell } from './dashboard-view';
import { formatCivilDate } from './format';
import { describeDonation, type CopyKey } from './log-view';
import { formatMinor, spokenMinor } from './money-format';

/** R-REC-04: what the toast says after automatic months were added; nothing when none were. */
export function monthlyAddedMessage(logged: number, tell: Tell): string | null {
  if (logged === 0) return null;
  const key: CopyKey = logged === 1 ? 'monthly.added.one' : 'monthly.added.other';
  return tell(key, { count: logged });
}

/** "March 2027", for "Started in". */
export const monthYearText = (month: MonthKey, tell: Tell): string =>
  `${tell(monthNameKey(`${month}-01` as CivilDate))} ${month.slice(0, 4)}`;

/** "Day 15", and "Day 31 or last day" for 29 to 31 (spec 10.1). */
export const dayText = (day: number, tell: Tell): string =>
  tell(day >= 29 ? 'monthly.day.last' : 'monthly.day.value', { day });

/** R-REC-05: the back-fill question shown once at setup. */
export function backfillQuestion(
  startMonth: MonthKey,
  months: number,
  tell: Tell,
): { readonly title: string; readonly message: string } {
  const key: CopyKey =
    months === 1 ? 'monthly.backfill.message.one' : 'monthly.backfill.message.other';
  return {
    title: tell('monthly.backfill.title'),
    message: tell(key, { month: monthYearText(startMonth, tell), count: months }),
  };
}

/** R-REC-05: "Monthly giving set up. {n} months added to your log." or "… First entry on {date}." */
export function setupMessage(
  saved: { readonly logged: number; readonly pending: number; readonly firstDate: CivilDate },
  tell: Tell,
): string {
  if (saved.logged > 0) {
    const key: CopyKey =
      saved.logged === 1 ? 'monthly.setup.added.one' : 'monthly.setup.added.other';
    return tell(key, { count: saved.logged });
  }
  if (saved.pending > 0) {
    const key: CopyKey =
      saved.pending === 1 ? 'monthly.setup.pending.one' : 'monthly.setup.pending.other';
    return tell(key, { count: saved.pending });
  }
  return tell('monthly.setup.first', { date: formatCivilDate(saved.firstDate) });
}

/** R-REC-06: "Did your S$50 to Masjid Sultan go out on 15 Jan 2027?" */
export function confirmQuestion(donation: StoredDonation, tell: Tell): string {
  return tell('monthly.confirm.question', {
    amount: formatMinor(donation.amountMinor, donation.currency),
    recipient: describeDonation(donation, tell).title,
    date: formatCivilDate(donation.date),
  });
}

/** The spoken form of the question, so amounts are read as money (spec 6.5). */
export function confirmSpoken(donation: StoredDonation, tell: Tell): string {
  return tell('monthly.confirm.question', {
    amount: spokenMinor(donation.amountMinor, donation.currency),
    recipient: describeDonation(donation, tell).title,
    date: formatCivilDate(donation.date),
  });
}
