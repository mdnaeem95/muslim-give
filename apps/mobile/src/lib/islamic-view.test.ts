import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  HIJRI_EVENTS,
  OCCASIONS,
  addDays,
  fromHijri,
  islamicDay,
  type CivilDate,
} from '@muslim-give/domain';
import {
  adjustmentFrom,
  adjustmentOptions,
  authorityFor,
  occasionFromParam,
  specialCard,
  upcomingLine,
} from './islamic-view';
import type { CopyKey } from './log-view';

const catalog = JSON.parse(
  readFileSync(join(process.cwd(), 'src', 'i18n', 'en.json'), 'utf8'),
) as Record<string, string>;
const tell = (key: CopyKey, params?: Readonly<Record<string, string | number>>): string =>
  (catalog[key] ?? `MISSING ${key}`).replace(/\{(\w+)\}/g, (_m, name: string) =>
    String(params?.[name] ?? `{${name}}`),
  );

function civil(year: number, month: number, day: number): CivilDate {
  const date = fromHijri({ year, month, day });
  if (date === null) throw new Error('test date outside the table');
  return date;
}

describe('spec 10.9 who announces the date', () => {
  it('names MUIS in Singapore and the local authority elsewhere', () => {
    expect(authorityFor('SG', tell)).toBe('MUIS');
    expect(authorityFor('MY', tell)).toBe('your local religious authority');
  });
});

describe('R-HIJ-03 the special-day card', () => {
  it('says today is the event, with the expected note for announced dates', () => {
    const card = specialCard(islamicDay(civil(1448, 10, 1), 0), 'SG', tell);
    expect(card).toEqual({
      title: 'Today is Eid al-Fitr',
      body: 'A good day for sadaqah.',
      expectedNote: 'Expected date. The official date is announced by MUIS.',
      occasion: 'eid_al_fitr',
    });
    expect(specialCard(islamicDay(civil(1448, 10, 1), 0), 'MY', tell)?.expectedNote).toBe(
      'Expected date. The official date is announced by your local religious authority.',
    );
  });

  it('has no expected note for a date nobody announces', () => {
    const card = specialCard(islamicDay(civil(1448, 1, 10), 0), 'SG', tell);
    expect(card).toMatchObject({
      title: 'Today is Ashura',
      expectedNote: null,
      occasion: 'ashura',
    });
  });

  it('counts Ramadan days, then speaks of Laylatul Qadr', () => {
    expect(specialCard(islamicDay(civil(1448, 9, 5), 0), 'SG', tell)).toEqual({
      title: 'Ramadan day 5',
      body: 'Every good deed in Ramadan counts for more.',
      expectedNote: null,
      occasion: 'ramadan',
    });
    expect(specialCard(islamicDay(civil(1448, 9, 25), 0), 'SG', tell)).toMatchObject({
      title: 'Ramadan day 25',
      occasion: 'laylatul_qadr',
    });
    expect(specialCard(islamicDay(civil(1448, 9, 25), 0), 'SG', tell)?.body).toContain(
      'Laylatul Qadr',
    );
  });

  it('shows nothing on an ordinary day', () => {
    expect(specialCard(islamicDay(civil(1448, 4, 5), 0), 'SG', tell)).toBeNull();
  });

  it('presets only occasions the Log knows', () => {
    for (const event of HIJRI_EVENTS) expect(OCCASIONS).toContain(event.code);
    expect(OCCASIONS).toContain('laylatul_qadr');
  });
});

describe('spec 10.3 the line under the date', () => {
  it('says an announced event is expected, and counts days', () => {
    const arafah = civil(1448, 12, 9);
    expect(upcomingLine(islamicDay(addDays(arafah, -3), 0), tell)).toBe(
      '· Day of Arafah expected in 3 days',
    );
    expect(upcomingLine(islamicDay(addDays(arafah, -1), 0), tell)).toBe(
      '· Day of Arafah expected in 1 day',
    );
  });

  it('is silent through Ramadan, where the card is always showing', () => {
    expect(upcomingLine(islamicDay(addDays(civil(1448, 10, 1), -3), 0), tell)).toBeNull();
  });

  it('leaves out "expected" for dates nobody announces', () => {
    expect(upcomingLine(islamicDay(civil(1448, 3, 1), 0), tell)).toBe('· Mawlid Nabi in 11 days');
  });

  it('is silent when a card is showing or nothing is near', () => {
    expect(upcomingLine(islamicDay(civil(1448, 10, 1), 0), tell)).toBeNull();
    expect(upcomingLine(islamicDay(civil(1448, 4, 1), 0), tell)).toBeNull();
  });
});

describe('E-20 the Profile adjustment choices', () => {
  it('offers one day earlier, as calculated, and one day later', () => {
    expect(adjustmentOptions(tell)).toEqual([
      { value: '-1', label: '1 day earlier' },
      { value: '0', label: 'As calculated' },
      { value: '1', label: '1 day later' },
    ]);
  });

  it('turns a chip value back into the adjustment, and refuses anything else', () => {
    expect(adjustmentFrom('-1')).toBe(-1);
    expect(adjustmentFrom('0')).toBe(0);
    expect(adjustmentFrom('1')).toBe(1);
    expect(adjustmentFrom('2')).toBeUndefined();
    expect(adjustmentFrom('')).toBeUndefined();
  });
});

describe('the Log opened by the card', () => {
  it('reads an occasion from the route, taking the first of a list', () => {
    expect(occasionFromParam('eid_al_fitr')).toBe('eid_al_fitr');
    expect(occasionFromParam(['ashura', 'ramadan'])).toBe('ashura');
  });

  it('ignores a missing, empty or unknown occasion', () => {
    expect(occasionFromParam(undefined)).toBeUndefined();
    expect(occasionFromParam([])).toBeUndefined();
    expect(occasionFromParam('birthday-party')).toBeUndefined();
    expect(occasionFromParam('')).toBeUndefined();
  });
});
