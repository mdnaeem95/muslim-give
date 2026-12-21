import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AnswerOutcome } from '@muslim-give/local-db';
import type { CopyKey } from './log-view';
import { answerToast, tapTarget } from './notification-tap';

const catalog = JSON.parse(
  readFileSync(join(process.cwd(), 'src', 'i18n', 'en.json'), 'utf8'),
) as Record<string, string>;
const tell = (key: CopyKey, params?: Readonly<Record<string, string | number>>): string =>
  (catalog[key] ?? `MISSING ${key}`).replace(/\{(\w+)\}/g, (_m, name: string) =>
    String(params?.[name] ?? `{${name}}`),
  );

const TAP = 'expo.modules.notifications.actions.DEFAULT';

describe('spec 11.2: a tap opens the matching screen with its preset', () => {
  it('opens the Log with the special day as the occasion', () => {
    expect(tapTarget({ type: 'islamic_day', eventCode: 'ashura' }, TAP)).toEqual({
      kind: 'log',
      param: 'occasion',
      value: 'ashura',
    });
  });

  it('opens the Log with the yearly reminder', () => {
    expect(tapTarget({ type: 'yearly', reminderId: 'r1' }, TAP)).toEqual({
      kind: 'log',
      param: 'reminder',
      value: 'r1',
    });
  });

  it('opens the Dashboard for the Friday note, where its card is', () => {
    expect(tapTarget({ type: 'friday' }, TAP)).toEqual({ kind: 'dashboard' });
  });

  it('opens the Dashboard when a notification lost the detail it needs', () => {
    expect(tapTarget({ type: 'islamic_day' }, TAP)).toEqual({ kind: 'dashboard' });
    expect(tapTarget({ type: 'yearly', reminderId: '' }, TAP)).toEqual({ kind: 'dashboard' });
  });

  it('does nothing for a notification that is not ours or says nothing', () => {
    expect(tapTarget(null, TAP)).toBeNull();
    expect(tapTarget('text', TAP)).toBeNull();
    expect(tapTarget({ type: 'other' }, TAP)).toBeNull();
    expect(tapTarget({ type: 5 }, TAP)).toBeNull();
    expect(tapTarget({}, TAP)).toBeNull();
  });
});

describe('R-REC-06: the buttons on a monthly confirmation', () => {
  const data = { type: 'monthly_confirm', ruleId: 'r1', month: '2027-03' };

  it('"Yes, log it" and "It didn\'t" name the rule and the month', () => {
    expect(tapTarget(data, 'yes')).toEqual({
      kind: 'answer',
      ruleId: 'r1',
      month: '2027-03',
      wentOut: true,
    });
    expect(tapTarget(data, 'no')).toEqual({
      kind: 'answer',
      ruleId: 'r1',
      month: '2027-03',
      wentOut: false,
    });
  });

  it('a plain tap only opens the Dashboard, where the question is', () => {
    expect(tapTarget(data, TAP)).toEqual({ kind: 'dashboard' });
  });

  it('a button with no usable rule or month opens the Dashboard instead of guessing', () => {
    expect(tapTarget({ ...data, ruleId: '' }, 'yes')).toEqual({ kind: 'dashboard' });
    expect(tapTarget({ ...data, month: '2027-13' }, 'yes')).toEqual({ kind: 'dashboard' });
    expect(tapTarget({ type: 'monthly_confirm', ruleId: 'r1' }, 'no')).toEqual({
      kind: 'dashboard',
    });
  });
});

describe('what the person is told after a button', () => {
  const outcome = (value: AnswerOutcome): ReturnType<typeof answerToast> =>
    answerToast(value, tell);

  it('says what was logged, or that the month was skipped', () => {
    expect(outcome({ status: 'logged', amountMinor: 5000, currency: 'SGD' })).toEqual({
      message: 'S$50.00 recorded. May it be accepted.',
      tone: 'default',
    });
    expect(outcome({ status: 'declined' })?.tone).toBe('default');
  });

  it('is calm about a month already answered elsewhere, and clear about a failure', () => {
    expect(outcome({ status: 'not_found' })).toBeNull();
    expect(outcome({ status: 'failed', code: 'device.missing' })?.tone).toBe('over');
  });
});
