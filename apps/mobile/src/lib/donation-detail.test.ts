import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CivilDate } from '@muslim-give/domain';
import type { StoredDonation } from '@muslim-give/local-db';
import { detailRows } from './donation-detail';

const catalog = JSON.parse(
  readFileSync(join(process.cwd(), 'src', 'i18n', 'en.json'), 'utf8'),
) as Record<string, string>;
const say = (key: string): string => catalog[key] ?? `MISSING ${key}`;

const donation = (over: Partial<StoredDonation> = {}): StoredDonation => ({
  id: 'd1',
  date: '2027-03-05' as CivilDate,
  amountMinor: 1250,
  currency: 'SGD',
  countryCode: 'SG',
  category: 'mosque',
  recipientName: 'Masjid Sultan',
  relationship: null,
  relationshipSide: null,
  relationshipLine: null,
  occasion: 'none',
  occasionOther: null,
  givingType: 'sadaqah',
  onBehalf: 'self',
  onBehalfName: null,
  note: null,
  source: 'manual',
  ...over,
});

const labels = (rows: readonly { label: string }[]): string[] => rows.map((row) => row.label);

describe('detailRows', () => {
  it('shows the essentials and leaves out what was not filled in', () => {
    const rows = detailRows(donation(), say);
    expect(rows).toEqual([
      { label: 'Amount', value: 'S$12.50', spoken: '12.50 Singapore dollars' },
      { label: 'Date', value: rows[1]?.value ?? '' },
      { label: 'Given to', value: 'Mosque' },
      { label: 'Name', value: 'Masjid Sultan' },
      { label: 'Country', value: 'Singapore' },
      { label: 'Type of giving', value: 'Sadaqah' },
    ]);
    expect(rows[1]?.value).toContain('2027');
  });

  it('shows everything for a fully filled-in gift to an individual', () => {
    const rows = detailRows(
      donation({
        category: 'individual',
        recipientName: 'Aisha',
        relationship: 'uncle',
        relationshipSide: 'mine',
        relationshipLine: 'maternal',
        occasion: 'wedding',
        givingType: 'zakat_harta',
        onBehalf: 'late_father',
        onBehalfName: 'Ahmad',
        note: 'for school',
        countryCode: 'SA',
        amountMinor: 5000,
        currency: 'SAR',
      }),
      say,
    );
    expect(labels(rows)).toEqual([
      'Amount',
      'Date',
      'Given to',
      'Name',
      'Relationship',
      'Country',
      'Occasion',
      'Type of giving',
      'Given on behalf of',
      'Note',
    ]);
    const byLabel = Object.fromEntries(rows.map((row) => [row.label, row.value]));
    expect(byLabel).toMatchObject({
      Amount: 'SAR 50.00',
      'Given to': 'Individual',
      Relationship: 'Uncle (maternal)',
      Country: 'Saudi Arabia',
      Occasion: 'Wedding',
      'Type of giving': 'Zakat harta',
      'Given on behalf of': 'My late father (Ahmad)',
      Note: 'for school',
    });
  });

  it('shows the occasion the person typed for "other" and who it was for without a name', () => {
    const rows = detailRows(
      donation({ occasion: 'other', occasionOther: 'Flood relief', onBehalf: 'other' }),
      say,
    );
    const byLabel = Object.fromEntries(rows.map((row) => [row.label, row.value]));
    expect(byLabel.Occasion).toBe('Flood relief');
    expect(byLabel['Given on behalf of']).toBe('Someone else');
  });

  it('leaves out the name when the gift was to a person who was not named', () => {
    const rows = detailRows(
      donation({ category: 'individual', recipientName: null, relationship: 'friends' }),
      say,
    );
    expect(labels(rows)).toEqual([
      'Amount',
      'Date',
      'Given to',
      'Relationship',
      'Country',
      'Type of giving',
    ]);
  });

  it('shows an unknown country code as it is', () => {
    const rows = detailRows(donation({ countryCode: 'ZZ' }), say);
    expect(rows.find((row) => row.label === 'Country')?.value).toBe('ZZ');
  });
});

describe('copy used by the detail screen exists', () => {
  it('has text for every detail key', () => {
    const keys = Object.keys(catalog).filter((key) => key.startsWith('detail.'));
    expect(keys.length).toBeGreaterThan(15);
    for (const key of keys) expect(catalog[key]).not.toBe('');
  });
});
