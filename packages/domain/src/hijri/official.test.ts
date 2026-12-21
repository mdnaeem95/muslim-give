import { addDays, parseCivilDate, type CivilDate } from '../dates/civil-date.js';
import { planNotifications } from '../notifications/plan.js';
import { hijriEventsBetween } from '../notifications/islamic-dates.js';
import { fromHijri, hijriOn, upcomingEvent, type OfficialMonthStart } from './hijri.js';
import { islamicDay } from './islamic-day.js';

function civil(year: number, month: number, day: number): CivilDate {
  const date = fromHijri({ year, month, day });
  if (date === null) throw new Error('test date outside the table');
  return date;
}
const d = (s: string): CivilDate => {
  const r = parseCivilDate(s);
  if (!r.ok) throw new Error(`bad fixture ${s}`);
  return r.value;
};
const start = (year: number, month: number, date: CivilDate): OfficialMonthStart => ({
  year,
  month,
  start: date,
});

const RAMADAN = civil(1448, 9, 1);
const SYAWAL = civil(1448, 10, 1);

describe('R-HIJ-07, spec 10.9: official month starts come first', () => {
  it('changes nothing with no announced start', () => {
    expect(hijriOn(RAMADAN, 0, [])).toEqual({
      hijri: { year: 1448, month: 9, day: 1 },
      official: false,
    });
    expect(hijriOn(d('1937-02-01'), 0, [])).toBeNull();
  });

  it('counts from an announced start one day later than the table', () => {
    const official = [start(1448, 9, addDays(RAMADAN, 1))];
    expect(hijriOn(addDays(RAMADAN, 1), 0, official)).toEqual({
      hijri: { year: 1448, month: 9, day: 1 },
      official: true,
    });
    expect(hijriOn(addDays(RAMADAN, 2), 0, official)).toEqual({
      hijri: { year: 1448, month: 9, day: 2 },
      official: true,
    });
    // The table's first day of Ramadan is now the last day of the month before (not official).
    const before = hijriOn(RAMADAN, 0, official);
    expect(before?.hijri.month).toBe(8);
    expect(before?.official).toBe(false);
  });

  it('counts from an announced start one day earlier than the table', () => {
    const official = [start(1448, 9, addDays(RAMADAN, -1))];
    expect(hijriOn(addDays(RAMADAN, -1), 0, official)?.hijri).toEqual({
      year: 1448,
      month: 9,
      day: 1,
    });
    expect(hijriOn(RAMADAN, 0, official)?.hijri).toEqual({ year: 1448, month: 9, day: 2 });
    expect(hijriOn(addDays(RAMADAN, -2), 0, official)).toMatchObject({
      hijri: { month: 8 },
      official: false,
    });
  });

  it('ignores the adjustment for an announced month and applies it to the rest', () => {
    const official = [start(1448, 9, RAMADAN)];
    expect(hijriOn(RAMADAN, 1, official)).toEqual({
      hijri: { year: 1448, month: 9, day: 1 },
      official: true,
    });
    // The adjustment still moves the months that were not announced: +1 starts Syawal a day early.
    expect(hijriOn(addDays(SYAWAL, -2), 1, official)).toMatchObject({
      hijri: { month: 9, day: 28 },
      official: true,
    });
    expect(hijriOn(addDays(SYAWAL, -1), 1, official)).toMatchObject({
      hijri: { month: 10, day: 1 },
      official: false,
    });
  });

  it('skips starts outside the table and for months that are not real', () => {
    const official = [start(1600, 9, RAMADAN), start(1448, 13, RAMADAN)];
    expect(hijriOn(RAMADAN, 0, official)).toEqual({
      hijri: { year: 1448, month: 9, day: 1 },
      official: false,
    });
  });

  it('works at both ends of the table, and falls back when the starts do not fit', () => {
    expect(hijriOn(d('1937-03-14'), 0, [])?.hijri).toEqual({ year: 1356, month: 1, day: 1 });
    expect(hijriOn(d('2077-11-16'), 0, [])?.hijri).toEqual({ year: 1500, month: 12, day: 30 });
    const last = d('2077-11-16');
    const late = [start(1500, 11, addDays(last, 1)), start(1500, 12, addDays(last, 2))];
    expect(hijriOn(last, 0, late)).toEqual({
      hijri: { year: 1500, month: 12, day: 30 },
      official: false,
    });
  });
});

describe('"expected" goes once the month start is announced', () => {
  it('on the Dashboard card', () => {
    expect(islamicDay(RAMADAN, 0).special).toMatchObject({ kind: 'event', expected: true });
    const official = [start(1448, 9, RAMADAN)];
    expect(islamicDay(RAMADAN, 0, official).special).toMatchObject({
      kind: 'event',
      expected: false,
    });
    expect(islamicDay(SYAWAL, 0, official).special).toMatchObject({ expected: true });
    expect(islamicDay(civil(1448, 1, 10), 0, official).special).toMatchObject({ expected: false });
  });

  it('moves the card to the announced day', () => {
    const official = [start(1448, 9, addDays(RAMADAN, 1))];
    expect(islamicDay(RAMADAN, 0, official).special).toBeNull();
    expect(islamicDay(addDays(RAMADAN, 1), 0, official).special).toMatchObject({
      kind: 'event',
      expected: false,
    });
    expect(islamicDay(addDays(RAMADAN, 2), 0, official).special).toMatchObject({
      kind: 'ramadan',
      day: 2,
    });
    expect(islamicDay(d('1937-02-01'), 0, official)).toEqual({
      hijri: null,
      special: null,
      upcoming: null,
    });
  });

  it('in "coming up"', () => {
    const today = addDays(RAMADAN, -3);
    expect(upcomingEvent(today, 0)).toMatchObject({ inDays: 3, official: false });
    const official = [start(1448, 9, addDays(RAMADAN, 1))];
    expect(upcomingEvent(today, 0, official)).toMatchObject({ inDays: 4, official: true });
    expect(islamicDay(today, 0, official).upcoming).toMatchObject({ inDays: 4, expected: false });
    expect(islamicDay(today, 0).upcoming).toMatchObject({ inDays: 3, expected: true });
  });
});

describe('notifications follow the announced dates (spec 11.3)', () => {
  const found = (official: readonly OfficialMonthStart[]) =>
    hijriEventsBetween(addDays(RAMADAN, -2), addDays(RAMADAN, 3), 0, official).filter(
      (e) => e.event.code === 'ramadan',
    );

  it('finds the event on the announced day, with whether it is official', () => {
    const calculated = found([]);
    expect(
      hijriEventsBetween(addDays(RAMADAN, -2), addDays(RAMADAN, 3), 0).filter(
        (e) => e.event.code === 'ramadan',
      ),
    ).toEqual(calculated);
    expect(calculated).toHaveLength(1);
    expect(calculated[0]?.date).toBe(RAMADAN);
    expect(calculated[0]?.official).toBe(false);
    const shifted = found([start(1448, 9, addDays(RAMADAN, 1))]);
    expect(shifted).toHaveLength(1);
    expect(shifted[0]?.date).toBe(addDays(RAMADAN, 1));
    expect(shifted[0]?.official).toBe(true);
  });

  it('plans the day and the evening before without "expected" once announced', () => {
    const snapshot = {
      reminders: [],
      rules: [],
      occurrences: [],
      hijriAdjustment: 0 as const,
      officialStarts: [start(1448, 9, addDays(RAMADAN, 1))],
      hasEntryToday: false,
    };
    const today = addDays(RAMADAN, -5);
    const settings = {
      showNames: false,
      islamicDays: true,
      yearly: false,
      friday: false,
      fridayMinutes: 660,
      monthly: false,
    };
    const plan = planNotifications(snapshot, { date: today, minutes: 0 }, settings).filter((item) =>
      item.key.startsWith('isl:ramadan'),
    );
    expect(plan.map((item) => item.date)).toEqual([RAMADAN, addDays(RAMADAN, 1)]);
    for (const item of plan) {
      expect(item.message).toMatchObject({ expected: false });
    }
    const expected = planNotifications(
      { ...snapshot, officialStarts: [] },
      { date: today, minutes: 0 },
      settings,
    ).filter((item) => item.key.startsWith('isl:ramadan'));
    expect(expected[0]?.message).toMatchObject({ expected: true });
  });
});
