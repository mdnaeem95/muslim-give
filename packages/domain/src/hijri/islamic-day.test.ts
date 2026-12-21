import { addDays, parseCivilDate, type CivilDate } from '../dates/civil-date.js';
import { fromHijri } from './hijri.js';
import { islamicDay } from './islamic-day.js';

function civil(year: number, month: number, day: number): CivilDate {
  const date = fromHijri({ year, month, day });
  if (date === null) throw new Error('test date outside the table');
  return date;
}

describe('R-HIJ-03 the special-day card', () => {
  it('names an event day, expected when the authority announces it', () => {
    const eid = islamicDay(civil(1448, 10, 1), 0);
    expect(eid.hijri).toEqual({ year: 1448, month: 10, day: 1 });
    expect(eid.special).toMatchObject({ kind: 'event', expected: true });
    expect(eid.special?.kind === 'event' ? eid.special.event.code : '').toBe('eid_al_fitr');
    const ashura = islamicDay(civil(1448, 1, 10), 0);
    expect(ashura.special).toMatchObject({ kind: 'event', expected: false });
  });

  it('counts the other Ramadan days, and turns to Laylatul Qadr from day 21', () => {
    expect(islamicDay(civil(1448, 9, 2), 0).special).toEqual({
      kind: 'ramadan',
      day: 2,
      laylatulQadr: false,
      occasion: 'ramadan',
    });
    expect(islamicDay(civil(1448, 9, 20), 0).special).toMatchObject({
      day: 20,
      laylatulQadr: false,
    });
    expect(islamicDay(civil(1448, 9, 21), 0).special).toEqual({
      kind: 'ramadan',
      day: 21,
      laylatulQadr: true,
      occasion: 'laylatul_qadr',
    });
    expect(islamicDay(civil(1448, 9, 29), 0).special).toMatchObject({ laylatulQadr: true });
  });

  it('shows the first day of Ramadan as an event, not as day 1', () => {
    expect(islamicDay(civil(1448, 9, 1), 0).special).toMatchObject({ kind: 'event' });
  });

  it('shows no card on an ordinary day', () => {
    expect(islamicDay(civil(1448, 4, 5), 0).special).toBeNull();
  });
});

describe('R-HIJ-04 coming up', () => {
  it('finds the nearest event 1 to 14 days ahead, with its expected tag', () => {
    const day = islamicDay(addDays(civil(1448, 10, 1), -5), 0);
    expect(day.upcoming).toMatchObject({ inDays: 5, expected: true });
    expect(day.upcoming?.event.code).toBe('eid_al_fitr');
    const early = islamicDay(civil(1448, 3, 1), 0);
    expect(early.upcoming).toMatchObject({ inDays: 11, expected: false });
    expect(early.upcoming?.event.code).toBe('mawlid_nabi');
  });

  it('has nothing when no event is within 14 days', () => {
    expect(islamicDay(civil(1448, 4, 1), 0).upcoming).toBeNull();
  });
});

describe('E-20 the Profile adjustment', () => {
  it('shifts the date and the event days by one day', () => {
    const eid = civil(1448, 10, 1);
    expect(islamicDay(eid, 0).special).toMatchObject({ kind: 'event' });
    // +1 means the Hijri date is one day later: the civil day before Eid is already Eid.
    const dayBefore = addDays(eid, -1);
    expect(islamicDay(dayBefore, 1).hijri).toMatchObject({ month: 10, day: 1 });
    expect(islamicDay(dayBefore, 1).special).toMatchObject({ kind: 'event' });
    expect(islamicDay(eid, -1).hijri).toMatchObject({ month: 9 });
  });
});

describe('R-HIJ-06 outside the table', () => {
  it('shows no Hijri date, card or upcoming event', () => {
    const date = parseCivilDate('1900-01-01');
    if (!date.ok) throw new Error('date');
    expect(islamicDay(date.value, 0)).toEqual({ hijri: null, special: null, upcoming: null });
  });
});
