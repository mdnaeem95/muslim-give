import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CivilDate } from '@muslim-give/domain';
import type { StoredDonation } from '@muslim-give/local-db';
import { duplicateCards, duplicateKey } from './duplicates-view';

const catalog = JSON.parse(
  readFileSync(join(process.cwd(), 'src', 'i18n', 'en.json'), 'utf8'),
) as Record<string, string>;
const say = (key: string): string => catalog[key] ?? `MISSING ${key}`;

const donation = (id: string, over: Partial<StoredDonation> = {}): StoredDonation => ({
  id,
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

describe('duplicateCards (spec 9.5)', () => {
  it('shows a group with who, the amount and date, and one numbered entry per donation', () => {
    const cards = duplicateCards(
      [['a', 'b']],
      [donation('a', { note: 'Friday' }), donation('b', { source: 'recurring' })],
      new Set<string>(),
      say,
    );
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({
      key: 'a|b',
      title: 'Masjid Sultan',
      subtitle: 'S$12.50 · 5 Mar 2027',
      entries: [
        { id: 'a', title: 'Entry 1', detail: 'Friday · Added by hand' },
        { id: 'b', title: 'Entry 2', detail: 'No note · Monthly giving' },
      ],
    });
    expect(cards[0]?.spoken).toContain('5 Mar 2027');
  });

  it('keeps the groups in the order given', () => {
    const rows = [donation('a'), donation('b'), donation('c'), donation('d')];
    const cards = duplicateCards(
      [
        ['c', 'd'],
        ['a', 'b'],
      ],
      rows,
      new Set<string>(),
      say,
    );
    expect(cards.map((card) => card.key)).toEqual(['c|d', 'a|b']);
  });

  it('leaves out a group the person chose to keep', () => {
    const rows = [donation('a'), donation('b'), donation('c'), donation('d')];
    const kept = new Set<string>([duplicateKey(['a', 'b'])]);
    const cards = duplicateCards(
      [
        ['a', 'b'],
        ['c', 'd'],
      ],
      rows,
      kept,
      say,
    );
    expect(cards.map((card) => card.key)).toEqual(['c|d']);
  });

  it('shows a group again once an entry has left it, because its key changed', () => {
    const kept = new Set<string>([duplicateKey(['a', 'b', 'c'])]);
    const cards = duplicateCards([['a', 'b']], [donation('a'), donation('b')], kept, say);
    expect(cards).toHaveLength(1);
  });

  it('skips a group when fewer than two of its entries are still there', () => {
    const rows = [donation('a')];
    expect(duplicateCards([['a', 'gone']], rows, new Set<string>(), say)).toEqual([]);
    expect(duplicateCards([['gone', 'also-gone']], rows, new Set<string>(), say)).toEqual([]);
  });

  it('shows nothing when there are no groups', () => {
    expect(duplicateCards([], [donation('a')], new Set<string>(), say)).toEqual([]);
  });
});
