import type { CivilDate, MonthDay, MonthKey } from '../dates/civil-date.js';
import { addDays } from '../dates/civil-date.js';
import { fromHijri } from '../hijri/hijri.js';
import {
  DEFAULT_NOTIFICATION_SETTINGS,
  MAX_PLANNED,
  PLAN_DAYS,
  planNotifications,
  type LocalMoment,
  type NotificationSettings,
  type NotificationSnapshot,
  type PlanRule,
} from './plan.js';

const civil = (text: string): CivilDate => text as CivilDate;
const month = (text: string): MonthKey => text as MonthKey;

const hijriDate = (year: number, m: number, day: number): CivilDate => {
  const date = fromHijri({ year, month: m, day });
  if (date === null) throw new Error('test date outside the table');
  return date;
};

const EMPTY: NotificationSnapshot = {
  reminders: [],
  rules: [],
  occurrences: [],
  hijriAdjustment: 0,
  officialStarts: [],
  hasEntryToday: false,
};

/** Every kind switched off, so a test turns on only what it checks. */
const NONE: NotificationSettings = {
  showNames: false,
  islamicDays: false,
  yearly: false,
  friday: false,
  fridayMinutes: 11 * 60,
  monthly: false,
};

const at = (date: CivilDate, hour = 0, minute = 0): LocalMoment => ({
  date,
  minutes: hour * 60 + minute,
});

const plan = (
  snapshot: Partial<NotificationSnapshot>,
  now: LocalMoment,
  settings: Partial<NotificationSettings>,
) => planNotifications({ ...EMPTY, ...snapshot }, now, { ...NONE, ...settings });

describe('spec 11.3 the plan as a whole', () => {
  it('has nothing to plan with nothing switched on', () => {
    expect(planNotifications(EMPTY, at(civil('2027-03-05')), NONE)).toEqual([]);
  });

  it('the defaults have everything on but Friday, and no names', () => {
    expect(DEFAULT_NOTIFICATION_SETTINGS).toEqual({
      showNames: false,
      islamicDays: true,
      yearly: true,
      friday: false,
      fridayMinutes: 660,
      monthly: true,
    });
  });

  it('looks 60 days ahead, soonest first', () => {
    const today = civil('2027-03-05');
    const result = plan({}, at(today), { friday: true });
    expect(result[0]?.date).toBe('2027-03-05');
    expect(result.at(-1)?.date).toBe('2027-04-30');
    expect(result.map((item) => item.date)).toEqual([...result.map((item) => item.date)].sort());
    expect(addDays(today, PLAN_DAYS)).toBe('2027-05-04');
  });

  it('keeps the same keys from one day to the next, so only what changed is touched', () => {
    const reminders = [{ id: 'r1', label: 'Mak', monthDay: '04-01' as MonthDay }];
    const first = plan({ reminders }, at(civil('2027-03-05')), { yearly: true, friday: true });
    const second = plan({ reminders }, at(civil('2027-03-06')), { yearly: true, friday: true });
    const shared = first.filter((item) => item.date >= '2027-03-06');
    expect(second.slice(0, shared.length).map((item) => item.key)).toEqual(
      shared.map((item) => item.key),
    );
  });

  it('is the same every time for the same input', () => {
    const input = { reminders: [{ id: 'r1', label: 'Mak', monthDay: '04-01' as MonthDay }] };
    const now = at(civil('2027-03-05'));
    expect(plan(input, now, DEFAULT_NOTIFICATION_SETTINGS)).toEqual(
      plan(input, now, DEFAULT_NOTIFICATION_SETTINGS),
    );
  });

  it('leaves out anything whose time has already passed today', () => {
    const reminders = [{ id: 'r1', label: 'Mak', monthDay: '03-05' as MonthDay }];
    const before = plan({ reminders }, at(civil('2027-03-05'), 8, 59), { yearly: true });
    const exactly = plan({ reminders }, at(civil('2027-03-05'), 9, 0), { yearly: true });
    expect(before.map((item) => item.key)).toEqual(['yr:r1:2027-03-05:day']);
    expect(exactly).toEqual([]);
  });

  it('keeps only the soonest 50, as iOS holds 64 pending', () => {
    const reminders = Array.from({ length: 70 }, (_, index) => ({
      id: `r${String(index).padStart(2, '0')}`,
      label: 'x',
      monthDay: `03-${String(6 + (index % 20)).padStart(2, '0')}` as MonthDay,
    }));
    const result = plan({ reminders }, at(civil('2027-03-05')), { yearly: true });
    expect(MAX_PLANNED).toBe(50);
    expect(result).toHaveLength(50);
    const all = plan({ reminders }, at(civil('2027-03-05')), { yearly: true });
    expect(all).toEqual(result);
    expect((result.at(-1)?.date ?? '') <= '2027-03-30').toBe(true);
  });

  it('orders by date, then time, then key', () => {
    const reminders = [
      { id: 'b', label: 'B', monthDay: '03-10' as MonthDay },
      { id: 'a', label: 'A', monthDay: '03-10' as MonthDay },
    ];
    const result = plan({ reminders }, at(civil('2027-03-05')), { yearly: true });
    expect(result.map((item) => item.key)).toEqual(['yr:a:2027-03-10:day', 'yr:b:2027-03-10:day']);
  });
});

describe('spec 11.2 special Islamic days', () => {
  it('notifies at 08:00 on the day, with no note the evening before for an ordinary event', () => {
    const ashura = hijriDate(1448, 1, 10);
    const result = plan({}, at(addDays(ashura, -3)), { islamicDays: true });
    expect(result).toEqual([
      {
        key: `isl:ashura:${ashura}:day`,
        date: ashura,
        minutes: 480,
        channel: 'islamic_days',
        message: { type: 'islamic_day', eventCode: 'ashura', phase: 'on_the_day', expected: false },
      },
    ]);
  });

  it('adds 20:00 the evening before for Ramadan and both Eids, marked expected', () => {
    for (const [code, [m, day]] of [
      ['ramadan', [9, 1]],
      ['eid_al_fitr', [10, 1]],
      ['eid_al_adha', [12, 10]],
    ] as const) {
      const date = hijriDate(1448, m, day);
      const eve = addDays(date, -1);
      const result = plan({}, at(addDays(date, -2)), { islamicDays: true }).filter(
        (item) => item.message.type === 'islamic_day' && item.message.eventCode === code,
      );
      expect(result).toEqual([
        {
          key: `isl:${code}:${date}:eve`,
          date: eve,
          minutes: 1200,
          channel: 'islamic_days',
          message: {
            type: 'islamic_day',
            eventCode: code,
            phase: 'evening_before',
            expected: true,
          },
        },
        {
          key: `isl:${code}:${date}:day`,
          date,
          minutes: 480,
          channel: 'islamic_days',
          message: { type: 'islamic_day', eventCode: code, phase: 'on_the_day', expected: true },
        },
      ]);
    }
  });

  it('gives the Day of Arafah only the morning note', () => {
    const arafah = hijriDate(1448, 12, 9);
    const result = plan({}, at(addDays(arafah, -1)), { islamicDays: true });
    const arafahItems = result.filter(
      (item) => item.message.type === 'islamic_day' && item.message.eventCode === 'day_of_arafah',
    );
    expect(arafahItems.map((item) => item.key)).toEqual([`isl:day_of_arafah:${arafah}:day`]);
  });

  it('moves with the person’s adjustment', () => {
    const ashura = hijriDate(1448, 1, 10);
    const now = at(addDays(ashura, -3));
    const later = plan({ hijriAdjustment: 1 }, now, { islamicDays: true });
    const earlier = plan({ hijriAdjustment: -1 }, now, { islamicDays: true });
    expect(later.map((item) => item.date)).toEqual([addDays(ashura, -1)]);
    expect(earlier.map((item) => item.date)).toEqual([addDays(ashura, 1)]);
  });

  it('drops the evening note when it has passed, keeping the morning one', () => {
    const eid = hijriDate(1448, 10, 1);
    const result = plan({}, at(addDays(eid, -1), 21, 0), { islamicDays: true });
    expect(result.map((item) => item.key)).toEqual([`isl:eid_al_fitr:${eid}:day`]);
  });

  it('still plans the evening note for an event just beyond the 60 days', () => {
    const ramadan = hijriDate(1448, 9, 1);
    const result = plan({}, at(addDays(ramadan, -(PLAN_DAYS + 1))), { islamicDays: true });
    expect(result.map((item) => item.key)).toContain(`isl:ramadan:${ramadan}:eve`);
    expect(result.map((item) => item.key)).not.toContain(`isl:ramadan:${ramadan}:day`);
  });

  it('plans nothing outside the calendar table', () => {
    expect(plan({}, at(civil('2200-01-01')), { islamicDays: true })).toEqual([]);
  });

  it('is left out when switched off', () => {
    const ashura = hijriDate(1448, 1, 10);
    expect(plan({}, at(addDays(ashura, -3)), { islamicDays: false })).toEqual([]);
  });
});

describe('R-YR-05 yearly dates', () => {
  const reminders = [{ id: 'r1', label: "Mak's birthday", monthDay: '03-12' as MonthDay }];

  it('notifies at 09:00, 7 days before and on the day', () => {
    expect(plan({ reminders }, at(civil('2027-03-05')), { yearly: true })).toEqual([
      {
        key: 'yr:r1:2027-03-12:before',
        date: '2027-03-05',
        minutes: 540,
        channel: 'dates_to_remember',
        message: { type: 'yearly', reminderId: 'r1', label: null, when: 'in_7_days' },
      },
      {
        key: 'yr:r1:2027-03-12:day',
        date: '2027-03-12',
        minutes: 540,
        channel: 'dates_to_remember',
        message: { type: 'yearly', reminderId: 'r1', label: null, when: 'today' },
      },
    ]);
  });

  it('names the reminder only when names are allowed', () => {
    const named = plan({ reminders }, at(civil('2027-03-05')), { yearly: true, showNames: true });
    expect(named.map((item) => item.message)).toEqual([
      { type: 'yearly', reminderId: 'r1', label: "Mak's birthday", when: 'in_7_days' },
      { type: 'yearly', reminderId: 'r1', label: "Mak's birthday", when: 'today' },
    ]);
  });

  it('has only the day itself when the week before has gone', () => {
    const result = plan({ reminders }, at(civil('2027-03-09')), { yearly: true });
    expect(result.map((item) => item.key)).toEqual(['yr:r1:2027-03-12:day']);
  });

  it('plans the week before for a date past the 60 days, but not the day itself', () => {
    const far = [{ id: 'r1', label: 'x', monthDay: '05-10' as MonthDay }];
    const result = plan({ reminders: far }, at(civil('2027-03-05')), { yearly: true });
    expect(result.map((item) => item.key)).toEqual(['yr:r1:2027-05-10:before']);
    const beyond = [{ id: 'r1', label: 'x', monthDay: '05-20' as MonthDay }];
    expect(plan({ reminders: beyond }, at(civil('2027-03-05')), { yearly: true })).toEqual([]);
  });

  it('has nothing once the day is over until next year', () => {
    const result = plan({ reminders }, at(civil('2027-03-12'), 9, 30), { yearly: true });
    expect(result).toEqual([]);
  });

  it('puts 29 February on 28 February in a year without one', () => {
    const leap = [{ id: 'r1', label: 'x', monthDay: '02-29' as MonthDay }];
    const result = plan({ reminders: leap }, at(civil('2027-02-20')), { yearly: true });
    expect(result.map((item) => item.key)).toEqual([
      'yr:r1:2027-02-28:before',
      'yr:r1:2027-02-28:day',
    ]);
  });

  it('is left out when switched off', () => {
    expect(plan({ reminders }, at(civil('2027-03-05')), { yearly: false })).toEqual([]);
  });
});

describe('R-FRI-04 Fridays', () => {
  it('notifies every Friday in the window at 11:00', () => {
    const result = plan({}, at(civil('2027-03-05'), 8), { friday: true });
    expect(result.map((item) => item.date)).toEqual([
      '2027-03-05',
      '2027-03-12',
      '2027-03-19',
      '2027-03-26',
      '2027-04-02',
      '2027-04-09',
      '2027-04-16',
      '2027-04-23',
      '2027-04-30',
    ]);
    expect(result[0]).toEqual({
      key: 'fri:2027-03-05',
      date: '2027-03-05',
      minutes: 660,
      channel: 'friday',
      message: { type: 'friday' },
    });
  });

  it('uses the time the person chose', () => {
    const result = plan({}, at(civil('2027-03-05'), 8), {
      friday: true,
      fridayMinutes: 9 * 60 + 30,
    });
    expect(result[0]?.minutes).toBe(570);
  });

  it('skips today when an entry is already logged, and keeps later Fridays', () => {
    const result = plan({ hasEntryToday: true }, at(civil('2027-03-05'), 8), { friday: true });
    expect(result[0]?.date).toBe('2027-03-12');
  });

  it('keeps today when it is not a Friday, whatever was logged', () => {
    const result = plan({ hasEntryToday: true }, at(civil('2027-03-04'), 8), { friday: true });
    expect(result[0]?.date).toBe('2027-03-05');
  });

  it('skips today once the time has passed', () => {
    const result = plan({}, at(civil('2027-03-05'), 11, 0), { friday: true });
    expect(result[0]?.date).toBe('2027-03-12');
  });

  it('is left out when switched off', () => {
    expect(plan({}, at(civil('2027-03-05')), { friday: false })).toEqual([]);
  });
});

describe('R-REC-06 monthly giving to confirm', () => {
  const rule = (over: Partial<PlanRule> = {}): PlanRule => ({
    id: 'rule1',
    dayOfMonth: 15,
    startMonth: month('2027-01'),
    resumeFromMonth: null,
    mode: 'confirm',
    status: 'active',
    recipientName: 'Masjid Sultan',
    ...over,
  });
  const run = (rules: PlanRule[], over: Partial<NotificationSnapshot> = {}, hour = 0) =>
    plan({ rules, ...over }, at(civil('2027-03-05'), hour), { monthly: true });

  it('notifies at 10:00 on each due date in the window', () => {
    expect(run([rule()])).toEqual([
      {
        key: 'mon:rule1:2027-03',
        date: '2027-03-15',
        minutes: 600,
        channel: 'monthly_giving',
        message: { type: 'monthly_confirm', ruleId: 'rule1', month: '2027-03', name: null },
      },
      {
        key: 'mon:rule1:2027-04',
        date: '2027-04-15',
        minutes: 600,
        channel: 'monthly_giving',
        message: { type: 'monthly_confirm', ruleId: 'rule1', month: '2027-04', name: null },
      },
    ]);
  });

  it('names the recipient only when names are allowed', () => {
    const result = plan({ rules: [rule()] }, at(civil('2027-03-05')), {
      monthly: true,
      showNames: true,
    });
    expect(result[0]?.message).toMatchObject({ name: 'Masjid Sultan' });
    const unnamed = plan({ rules: [rule({ recipientName: null })] }, at(civil('2027-03-05')), {
      monthly: true,
      showNames: true,
    });
    expect(unnamed[0]?.message).toMatchObject({ name: null });
  });

  it('leaves out automatic, paused and stopped rules', () => {
    expect(run([rule({ mode: 'auto' })])).toEqual([]);
    expect(run([rule({ status: 'paused' })])).toEqual([]);
    expect(run([rule({ status: 'stopped' })])).toEqual([]);
  });

  it('leaves out a month already answered, but keeps one still waiting', () => {
    const answered = (status: 'logged' | 'declined' | 'skipped') => ({
      occurrences: [{ ruleId: 'rule1', month: month('2027-03'), status }],
    });
    for (const status of ['logged', 'declined', 'skipped'] as const) {
      expect(run([rule()], answered(status)).map((item) => item.key)).toEqual([
        'mon:rule1:2027-04',
      ]);
    }
    const waiting = {
      occurrences: [{ ruleId: 'rule1', month: month('2027-03'), status: 'pending' as const }],
    };
    expect(run([rule()], waiting).map((item) => item.key)).toEqual([
      'mon:rule1:2027-03',
      'mon:rule1:2027-04',
    ]);
    const other = {
      occurrences: [{ ruleId: 'other', month: month('2027-03'), status: 'logged' as const }],
    };
    expect(run([rule()], other)).toHaveLength(2);
  });

  it('starts at the later of the start and resume months', () => {
    expect(run([rule({ startMonth: month('2027-04') })]).map((i) => i.key)).toEqual([
      'mon:rule1:2027-04',
    ]);
    expect(run([rule({ resumeFromMonth: month('2027-04') })]).map((i) => i.key)).toEqual([
      'mon:rule1:2027-04',
    ]);
    expect(run([rule({ resumeFromMonth: month('2026-06') })]).map((i) => i.key)).toEqual([
      'mon:rule1:2027-03',
      'mon:rule1:2027-04',
    ]);
  });

  it('puts the 31st on the last day of a shorter month', () => {
    const result = plan({ rules: [rule({ dayOfMonth: 31 })] }, at(civil('2027-03-05')), {
      monthly: true,
    });
    expect(result.map((item) => item.date)).toEqual(['2027-03-31', '2027-04-30']);
  });

  it('skips a due date already behind today and one beyond the window', () => {
    const result = plan({ rules: [rule({ dayOfMonth: 1 })] }, at(civil('2027-03-05')), {
      monthly: true,
    });
    expect(result.map((item) => item.date)).toEqual(['2027-04-01', '2027-05-01']);
    const far = plan({ rules: [rule({ dayOfMonth: 20 })] }, at(civil('2027-03-05')), {
      monthly: true,
    });
    expect(far.map((item) => item.date)).toEqual(['2027-03-20', '2027-04-20']);
  });

  it('keeps today’s note until 10:00, then drops it', () => {
    const due = rule({ dayOfMonth: 5 });
    expect(run([due], {}, 9).map((item) => item.key)[0]).toBe('mon:rule1:2027-03');
    expect(run([due], {}, 10).map((item) => item.key)[0]).toBe('mon:rule1:2027-04');
  });

  it('is left out when switched off', () => {
    expect(plan({ rules: [rule()] }, at(civil('2027-03-05')), { monthly: false })).toEqual([]);
  });
});

describe('spec 11.2 privacy', () => {
  it('never puts an amount in a plan, whatever is switched on', () => {
    const result = planNotifications(
      {
        ...EMPTY,
        reminders: [{ id: 'r1', label: 'Mak', monthDay: '03-12' as MonthDay }],
        rules: [
          {
            id: 'rule1',
            dayOfMonth: 15,
            startMonth: month('2027-01'),
            resumeFromMonth: null,
            mode: 'confirm',
            status: 'active',
            recipientName: 'Masjid Sultan',
          },
        ],
      },
      at(civil('2027-03-05')),
      { ...DEFAULT_NOTIFICATION_SETTINGS, friday: true, showNames: true },
    );
    expect(result.length > 5).toBe(true);
    expect(JSON.stringify(result)).not.toMatch(/amount|S\$|\d+\.\d{2}/i);
  });
});
