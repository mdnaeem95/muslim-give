import {
  draftFromDonation,
  fridayRepeatCandidate,
  isFridayCardVisible,
  type CivilDate,
  type DonationDraft,
  type FormContext,
  type HomeContext,
} from '@muslim-give/domain';
import type { StoredDonation, StoredProfile } from '@muslim-give/local-db';
import { toDashboardEntry, type Tell } from './dashboard-view';
import { describeDonation } from './log-view';
import { formatMinor, spokenMinor } from './money-format';
import { reminderIdFromParam } from './reminder-view';

/** What the Friday card on the Dashboard shows (R-FRI-02, R-FRI-03). */
export interface FridayCard {
  readonly title: string;
  readonly body: string;
  /** "Log S$10.00 to Masjid Sultan again", or "Log a donation" with no earlier Friday gift. */
  readonly action: string;
  /** What a screen reader says for the action: the amount in words, never the symbol. */
  readonly actionSpoken: string;
  /** The Friday gift the action repeats, or null for a plain "Log a donation". */
  readonly repeatId: string | null;
}

/** The card for today, or null when it should not show (off, not Friday, dismissed, or already gave). */
export function fridayCard(
  input: {
    readonly donations: readonly StoredDonation[];
    readonly profile: Pick<StoredProfile, 'fridayReminder' | 'fridayDismissedDate'>;
    readonly home: HomeContext;
    readonly today: CivilDate;
  },
  tell: Tell,
): FridayCard | null {
  const { donations, profile, home, today } = input;
  const visible = isFridayCardVisible({
    today,
    enabled: profile.fridayReminder,
    dismissedDate: profile.fridayDismissedDate,
    hasEntryDatedToday: donations.some((donation) => donation.date === today),
  });
  if (!visible) return null;
  const candidate = fridayRepeatCandidate(
    donations.map((donation) => ({ ...toDashboardEntry(donation), donation })),
    home,
  );
  const base = { title: tell('friday.title'), body: tell('friday.body') };
  if (candidate === null) {
    const action = tell('friday.log');
    return { ...base, action, actionSpoken: action, repeatId: null };
  }
  const { donation } = candidate;
  const recipient = describeDonation(donation, tell).title;
  const say = (amount: string): string => tell('friday.log.again', { amount, recipient });
  return {
    ...base,
    action: say(formatMinor(donation.amountMinor, donation.currency)),
    actionSpoken: say(spokenMinor(donation.amountMinor, donation.currency)),
    repeatId: donation.id,
  };
}

/**
 * R-LOG-07: the Log form filled in from last Friday's gift, dated today. The Log tab saves it as
 * a Friday repeat.
 */
export function presetFromFriday(donation: StoredDonation, context: FormContext): DonationDraft {
  return { ...draftFromDonation(donation, context), date: context.today };
}

/** The Friday gift's ID in a route parameter, read the same way as a reminder's. */
export const fridayIdFromParam = reminderIdFromParam;
