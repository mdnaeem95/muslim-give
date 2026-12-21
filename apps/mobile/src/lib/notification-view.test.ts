import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type {
  CivilDate,
  MonthKey,
  NotificationMessage,
  PlannedNotification,
} from '@muslim-give/domain';
import type { ScheduledEntry } from '@muslim-give/local-db';
import type { CopyKey } from './log-view';
import {
  notificationBody,
  notificationData,
  permissionStep,
  profileNotice,
  scheduleActions,
  syncSchedule,
  wantedFrom,
  type SchedulePort,
  type WantedNotification,
} from './notification-view';

const catalog = JSON.parse(
  readFileSync(join(process.cwd(), 'src', 'i18n', 'en.json'), 'utf8'),
) as Record<string, string>;
const tell = (key: CopyKey, params?: Readonly<Record<string, string | number>>): string =>
  (catalog[key] ?? `MISSING ${key}`).replace(/\{(\w+)\}/g, (_m, name: string) =>
    String(params?.[name] ?? `{${name}}`),
  );

const islamic = (
  eventCode: string,
  phase: 'on_the_day' | 'evening_before',
  expected: boolean,
): NotificationMessage => ({ type: 'islamic_day', eventCode, phase, expected });

describe('R-NOT: the words on the lock screen (spec 11.2)', () => {
  it('says the special day, and "expected" until it is official', () => {
    expect(notificationBody(islamic('ashura', 'on_the_day', false), tell)).toBe(
      'Today is Ashura. A good day for sadaqah.',
    );
    expect(notificationBody(islamic('eid_al_fitr', 'evening_before', true), tell)).toBe(
      'Eid al-Fitr is expected tomorrow.',
    );
    expect(notificationBody(islamic('eid_al_adha', 'on_the_day', true), tell)).toBe(
      'Eid al-Adha is expected today.',
    );
    expect(notificationBody(islamic('ashura', 'evening_before', false), tell)).toBe(
      'Ashura is tomorrow.',
    );
  });

  it('calls the first day of Ramadan "Ramadan" in a sentence', () => {
    expect(notificationBody(islamic('ramadan', 'evening_before', true), tell)).toBe(
      'Ramadan is expected tomorrow.',
    );
  });

  it('names the date only when the planner passed a name', () => {
    const named = (when: 'in_7_days' | 'today', label: string | null): NotificationMessage => ({
      type: 'yearly',
      reminderId: 'r1',
      label,
      when,
    });
    expect(notificationBody(named('in_7_days', "Mak's birthday"), tell)).toBe(
      "Mak's birthday is in 7 days.",
    );
    expect(notificationBody(named('today', "Mak's birthday"), tell)).toBe("Today: Mak's birthday.");
    expect(notificationBody(named('in_7_days', null), tell)).toBe(
      'A date you asked to remember is in 7 days.',
    );
    expect(notificationBody(named('today', null), tell)).toBe(
      'A date you asked to remember is today.',
    );
  });

  it('greets on Fridays', () => {
    expect(notificationBody({ type: 'friday' }, tell)).toBe(
      'Jumaah Mubarak. A good day for sadaqah.',
    );
  });

  it('asks about a monthly gift, by name only when allowed', () => {
    const month = '2027-03' as MonthKey;
    expect(
      notificationBody(
        { type: 'monthly_confirm', ruleId: 'r', month, name: 'Masjid Sultan' },
        tell,
      ),
    ).toBe('Did your monthly gift to Masjid Sultan go out today?');
    expect(
      notificationBody({ type: 'monthly_confirm', ruleId: 'r', month, name: null }, tell),
    ).toBe('You have a monthly gift to confirm.');
  });
});

const planned = (
  key: string,
  minutes: number,
  message: NotificationMessage,
): PlannedNotification => ({
  key,
  date: '2027-03-05' as CivilDate,
  minutes,
  channel: 'friday',
  message,
});

describe('what a tap needs, and the buttons', () => {
  it('names the screen and the record, never a name or an amount', () => {
    expect(notificationData(islamic('ashura', 'on_the_day', false))).toEqual({
      type: 'islamic_day',
      eventCode: 'ashura',
    });
    expect(
      notificationData({
        type: 'yearly',
        reminderId: 'r1',
        label: "Mak's birthday",
        when: 'today',
      }),
    ).toEqual({ type: 'yearly', reminderId: 'r1' });
    expect(notificationData({ type: 'friday' })).toEqual({ type: 'friday' });
    expect(
      notificationData({
        type: 'monthly_confirm',
        ruleId: 'r1',
        month: '2027-03' as MonthKey,
        name: 'Masjid Sultan',
      }),
    ).toEqual({ type: 'monthly_confirm', ruleId: 'r1', month: '2027-03' });
  });

  it('puts the two buttons on the monthly question only', () => {
    const [monthly, friday] = wantedFrom(
      [
        planned('mon:r1:2027-03', 600, {
          type: 'monthly_confirm',
          ruleId: 'r1',
          month: '2027-03' as MonthKey,
          name: null,
        }),
        planned('fri:2027-03-05', 660, { type: 'friday' }),
      ],
      tell,
    );
    expect(monthly).toMatchObject({
      category: 'monthlyconfirm',
      data: { key: 'mon:r1:2027-03', type: 'monthly_confirm', ruleId: 'r1', month: '2027-03' },
    });
    expect(friday).toMatchObject({ category: 'general', data: { key: 'fri:2027-03-05' } });
  });
});

describe('the plan in words', () => {
  it('writes the time as local date and clock, the app name as title, and a changing id', () => {
    const [first] = wantedFrom([planned('fri:2027-03-05', 665, { type: 'friday' })], tell);
    expect(first).toMatchObject({
      key: 'fri:2027-03-05',
      fireAt: '2027-03-05T11:05',
      at: { year: 2027, month: 3, day: 5, hour: 11, minute: 5 },
      channel: 'friday',
      title: 'Muslim Give',
      body: 'Jumaah Mubarak. A good day for sadaqah.',
    });
    expect(first?.id.startsWith('mg:fri:2027-03-05~')).toBe(true);
  });

  it('gives the same id for the same notification, and a new one when the words or time change', () => {
    const idOf = (minutes: number, label: string | null): string | undefined =>
      wantedFrom(
        [
          planned('yr:r1:2027-03-12:day', minutes, {
            type: 'yearly',
            reminderId: 'r1',
            label,
            when: 'today',
          }),
        ],
        tell,
      )[0]?.id;
    expect(idOf(540, null)).toBe(idOf(540, null));
    expect(idOf(540, null)).not.toBe(idOf(540, 'Mak'));
    expect(idOf(540, null)).not.toBe(idOf(541, null));
  });
});

const wanted = (key: string, id = `mg:${key}~1`): WantedNotification => ({
  key,
  id,
  fireAt: '2027-03-05T11:00',
  at: { year: 2027, month: 3, day: 5, hour: 11, minute: 0 },
  channel: 'friday',
  category: 'general',
  data: { type: 'friday' },
  title: 'Muslim Give',
  body: 'x',
});
const entry = (item: WantedNotification): ScheduledEntry => ({
  key: item.key,
  notificationId: item.id,
  fireAt: item.fireAt,
});

describe('spec 11.3: only what changed is added or cancelled', () => {
  it('leaves alone what the table and the system both hold', () => {
    const a = wanted('a');
    expect(scheduleActions([a], [entry(a)], [a.id])).toEqual({ cancel: [], add: [] });
  });

  it('adds what is new', () => {
    const a = wanted('a');
    expect(scheduleActions([a], [], [])).toEqual({ cancel: [], add: [a] });
  });

  it('replaces one whose words or time changed: cancels the old id, adds the new', () => {
    const old = wanted('a', 'mg:a~1');
    const changed = wanted('a', 'mg:a~2');
    expect(scheduleActions([changed], [entry(old)], [old.id])).toEqual({
      cancel: ['mg:a~1'],
      add: [changed],
    });
  });

  it('adds again one the system lost, or the table lost', () => {
    const a = wanted('a');
    expect(scheduleActions([a], [entry(a)], [])).toEqual({ cancel: [], add: [a] });
    expect(scheduleActions([a], [], [a.id])).toEqual({ cancel: [], add: [a] });
  });

  it('cancels one of ours the plan no longer wants, even if the table forgot it', () => {
    const gone = wanted('gone');
    expect(scheduleActions([], [], [gone.id]).cancel).toEqual([gone.id]);
    expect(scheduleActions([], [entry(gone)], [gone.id]).cancel).toEqual([gone.id]);
  });

  it('never cancels what the system holds that is not ours', () => {
    expect(scheduleActions([], [], ['expo-other', 'push-1']).cancel).toEqual([]);
  });

  it('does not cancel what the system no longer holds', () => {
    const gone = wanted('gone');
    expect(scheduleActions([], [entry(gone)], []).cancel).toEqual([]);
  });
});

interface Calls {
  readonly scheduled: string[];
  readonly cancelled: string[];
}
const portOf = (
  system: string[],
  failing: { schedule?: string; cancel?: string } = {},
): { port: SchedulePort; calls: Calls } => {
  const calls: Calls = { scheduled: [], cancelled: [] };
  const port: SchedulePort = {
    scheduledIds: () => Promise.resolve(system),
    schedule: (item) => {
      if (item.id === failing.schedule) return Promise.reject(new Error('refused'));
      calls.scheduled.push(item.id);
      return Promise.resolve();
    },
    cancel: (id) => {
      if (id === failing.cancel) return Promise.reject(new Error('refused'));
      calls.cancelled.push(id);
      return Promise.resolve();
    },
  };
  return { port, calls };
};

describe('bringing the system to the plan', () => {
  it('cancels, adds, and reports the table that results', async () => {
    const keep = wanted('keep');
    const fresh = wanted('fresh');
    const gone = wanted('gone');
    const { port, calls } = portOf([keep.id, gone.id, 'push-1']);
    const outcome = await syncSchedule([keep, fresh], [entry(keep), entry(gone)], port);
    expect(calls).toEqual({ scheduled: [fresh.id], cancelled: [gone.id] });
    expect(outcome.failed).toBe(0);
    expect(outcome.entries).toEqual([entry(keep), entry(fresh)]);
  });

  it('keeps going after a failure, leaves the failed one out of the table and counts it', async () => {
    const bad = wanted('bad');
    const good = wanted('good');
    const stuck = wanted('stuck');
    const { port, calls } = portOf([stuck.id], { schedule: bad.id, cancel: stuck.id });
    const outcome = await syncSchedule([bad, good], [entry(stuck)], port);
    expect(calls.scheduled).toEqual([good.id]);
    expect(outcome.failed).toBe(2);
    expect(outcome.entries).toEqual([entry(good)]);
  });

  it('with nothing wanted (permission off) cancels all of ours and empties the table', async () => {
    const a = wanted('a');
    const { port, calls } = portOf([a.id]);
    const outcome = await syncSchedule([], [entry(a)], port);
    expect(calls.cancelled).toEqual([a.id]);
    expect(outcome).toEqual({ entries: [], failed: 0 });
  });
});

describe('spec 11.1: permission', () => {
  it('goes ahead when allowed, explains first when never asked, and never re-asks after a no', () => {
    expect(permissionStep('granted')).toBe('proceed');
    expect(permissionStep('undetermined')).toBe('explain');
    expect(permissionStep('denied')).toBe('blocked');
  });

  it('tells Profile to show "off" with a way to Settings only after a refusal', () => {
    expect(profileNotice('denied', tell)).toEqual({
      text: 'Notifications are off. Turn on in Settings',
      action: 'Open Settings',
    });
    expect(profileNotice('undetermined', tell)).toBeNull();
    expect(profileNotice('granted', tell)).toBeNull();
  });
});
