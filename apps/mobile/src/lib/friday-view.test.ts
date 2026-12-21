import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CivilDate, FormContext } from '@muslim-give/domain';
import type { StoredDonation } from '@muslim-give/local-db';
import { fridayCard, fridayIdFromParam, presetFromFriday } from './friday-view';
import type { CopyKey } from './log-view';

const catalog = JSON.parse(
  readFileSync(join(process.cwd(), 'src', 'i18n', 'en.json'), 'utf8'),
) as Record<string, string>;
const tell = (key: CopyKey, params?: Readonly<Record<string, string | number>>): string =>
  (catalog[key] ?? `MISSING ${key}`).replace(/\{(\w+)\}/g, (_m, name: string) =>
    String(params?.[name] ?? `{${name}}`),
  );

const FRIDAY = '2026-12-25' as CivilDate;
const LAST_FRIDAY = '2026-12-18' as CivilDate;
const home = { homeCountry: 'SG', homeCurrency: 'SGD' };
interface Settings {
  readonly fridayReminder: boolean;
  readonly fridayDismissedDate: CivilDate | null;
}
const on: Settings = { fridayReminder: true, fridayDismissedDate: null };

const donation = (id: string, over: Partial<StoredDonation> = {}): StoredDonation => ({
  id,
  date: LAST_FRIDAY,
  amountMinor: 1000,
  currency: 'SGD',
  countryCode: 'SG',
  category: 'mosque',
  recipientName: 'Masjid Sultan',
  relationship: null,
  relationshipSide: null,
  relationshipLine: null,
  occasion: 'friday_prayer',
  occasionOther: null,
  givingType: 'sadaqah',
  onBehalf: 'self',
  onBehalfName: null,
  note: null,
  source: 'manual',
  ...over,
});

const card = (donations: readonly StoredDonation[], today: CivilDate = FRIDAY, profile = on) =>
  fridayCard({ donations, profile, home, today }, tell);

describe('R-FRI-02 when the Friday card shows', () => {
  it('shows on a Friday with the greeting', () => {
    expect(card([])).toMatchObject({
      title: 'Jumaah Mubarak.',
      body: 'A good day for sadaqah.',
    });
  });

  it('stays away when it is off', () => {
    expect(card([], FRIDAY, { fridayReminder: false, fridayDismissedDate: null })).toBeNull();
  });

  it('stays away on other days', () => {
    expect(card([], '2026-12-24' as CivilDate)).toBeNull();
    expect(card([], '2026-12-26' as CivilDate)).toBeNull();
  });

  it('stays away once dismissed today, but comes back next Friday', () => {
    const dismissed = { fridayReminder: true, fridayDismissedDate: FRIDAY };
    expect(card([], FRIDAY, dismissed)).toBeNull();
    expect(card([], '2027-01-01' as CivilDate, dismissed)).not.toBeNull();
  });

  it('stays away once any entry is dated today', () => {
    expect(card([donation('d1', { date: FRIDAY, category: 'charity' })])).toBeNull();
  });
});

describe('R-FRI-03 what the button does', () => {
  it('is a plain "Log a donation" with no Friday gift to repeat', () => {
    expect(card([])).toMatchObject({
      action: 'Log a donation',
      actionSpoken: 'Log a donation',
      repeatId: null,
    });
    expect(card([donation('d1', { date: '2026-12-17' as CivilDate })])).toMatchObject({
      repeatId: null,
    });
  });

  it('offers to repeat the most recent Friday gift, in words for a screen reader too', () => {
    expect(card([donation('old', { date: '2026-12-11' as CivilDate }), donation('d1')])).toEqual({
      title: 'Jumaah Mubarak.',
      body: 'A good day for sadaqah.',
      action: 'Log S$10.00 to Masjid Sultan again',
      actionSpoken: 'Log 10.00 Singapore dollars to Masjid Sultan again',
      repeatId: 'd1',
    });
  });

  it('skips overseas and Eid Planner gifts', () => {
    const entries = [
      donation('overseas', { countryCode: 'SA', currency: 'SAR' }),
      donation('eid', { source: 'eid_person' }),
      donation('home', { date: '2026-12-11' as CivilDate }),
    ];
    expect(card(entries)?.repeatId).toBe('home');
  });

  it('names a person by relationship when no name was typed', () => {
    const gift = donation('d1', {
      category: 'individual',
      recipientName: null,
      relationship: 'mother',
    });
    expect(card([gift])?.action).toBe('Log S$10.00 to Mother again');
  });
});

describe('R-LOG-07 the Log form from last Friday’s gift', () => {
  const context: FormContext = { home, maritalStatus: 'single', today: FRIDAY };

  it('fills the gift and dates it today', () => {
    expect(presetFromFriday(donation('d1', { note: 'for the roof' }), context)).toMatchObject({
      where: 'home',
      category: 'mosque',
      recipientName: 'Masjid Sultan',
      occasion: 'friday_prayer',
      amountText: '10',
      note: 'for the roof',
      date: FRIDAY,
    });
  });

  it('reads the gift ID from a route parameter', () => {
    expect(fridayIdFromParam('d1')).toBe('d1');
    expect(fridayIdFromParam(undefined)).toBeUndefined();
  });
});
