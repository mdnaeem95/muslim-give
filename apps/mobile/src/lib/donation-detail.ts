import { findCountry, relationshipLabel } from '@muslim-give/domain';
import type { StoredDonation } from '@muslim-give/local-db';
import { formatCivilDate } from './format';
import { relationshipText, type Say } from './log-view';
import { formatMinor, spokenMinor } from './money-format';

/** One labelled line on the donation detail screen. */
export interface DetailRow {
  readonly label: string;
  readonly value: string;
  /** What a screen reader says instead of `value`, for amounts. */
  readonly spoken?: string;
}

/** What the detail screen shows for a saved donation, in reading order; empty fields are left out. */
export function detailRows(donation: StoredDonation, say: Say): DetailRow[] {
  const rows: DetailRow[] = [
    {
      label: say('detail.amount'),
      value: formatMinor(donation.amountMinor, donation.currency),
      spoken: spokenMinor(donation.amountMinor, donation.currency),
    },
    { label: say('detail.date'), value: formatCivilDate(donation.date) },
    { label: say('detail.category'), value: say(`log.category.${donation.category}`) },
  ];
  if (donation.recipientName !== null) {
    rows.push({ label: say('detail.name'), value: donation.recipientName });
  }
  if (donation.relationship !== null) {
    const label = relationshipLabel(
      donation.relationship,
      donation.relationshipSide,
      donation.relationshipLine,
    );
    rows.push({ label: say('detail.relationship'), value: relationshipText(label, say) });
  }
  rows.push({
    label: say('detail.country'),
    value: findCountry(donation.countryCode)?.name ?? donation.countryCode,
  });
  if (donation.occasion !== 'none') {
    rows.push({
      label: say('detail.occasion'),
      value: donation.occasionOther ?? say(`occasion.${donation.occasion}`),
    });
  }
  rows.push({ label: say('detail.givingType'), value: say(`givingType.${donation.givingType}`) });
  if (donation.onBehalf !== 'self') {
    const who = say(`onBehalf.${donation.onBehalf}`);
    rows.push({
      label: say('detail.onBehalf'),
      value: donation.onBehalfName === null ? who : `${who} (${donation.onBehalfName})`,
    });
  }
  if (donation.note !== null) rows.push({ label: say('detail.note'), value: donation.note });
  return rows;
}
