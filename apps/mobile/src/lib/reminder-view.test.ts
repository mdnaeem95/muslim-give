import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { initialDraft, type CivilDate, type FormContext, type MonthDay } from '@muslim-give/domain';
import type { StoredReminder } from '@muslim-give/local-db';
import type { CopyKey } from './log-view';
import {
  dueCards,
  monthDayText,
  presetFromReminder,
  profileRows,
  reminderIdFromParam,
  suggestedLabel,
  weekdayAndDate,
  whenText,
  type LabelFields,
} from './reminder-view';

const catalog = JSON.parse(
  readFileSync(join(process.cwd(), 'src', 'i18n', 'en.json'), 'utf8'),
) as Record<string, string>;
const tell = (key: CopyKey, params?: Readonly<Record<string, string | number>>): string =>
  (catalog[key] ?? `MISSING ${key}`).replace(/\{(\w+)\}/g, (_m, name: string) =>
    String(params?.[name] ?? `{${name}}`),
  );

const fields = (over: Partial<LabelFields> = {}): LabelFields => ({
  category: 'individual',
  recipientName: 'Mak',
  relationship: 'mother',
  occasion: 'birthday',
  occasionOther: '',
  ...over,
});

describe('R-YR-01 the name suggested for a reminder', () => {
  it('names a birthday after the person', () => {
    expect(suggestedLabel(fields(), tell)).toBe("Mak's birthday");
  });

  it('uses the relationship when no name was typed', () => {
    expect(suggestedLabel(fields({ recipientName: '  ' }), tell)).toBe("Mother's birthday");
  });

  it('is just "Birthday" when there is nobody to name', () => {
    expect(suggestedLabel(fields({ recipientName: '', relationship: null }), tell)).toBe(
      'Birthday',
    );
  });

  it('names an anniversary after a named person, else plain "Anniversary"', () => {
    expect(suggestedLabel(fields({ occasion: 'anniversary', recipientName: 'Aisha' }), tell)).toBe(
      "Aisha's anniversary",
    );
    expect(suggestedLabel(fields({ occasion: 'anniversary', recipientName: '' }), tell)).toBe(
      'Anniversary',
    );
    expect(
      suggestedLabel(
        fields({
          occasion: 'anniversary',
          category: 'mosque',
          relationship: null,
          recipientName: 'Masjid Sultan',
        }),
        tell,
      ),
    ).toBe('Anniversary');
  });

  it('joins any other occasion and the person with a dot', () => {
    expect(suggestedLabel(fields({ occasion: 'doa_tahlil' }), tell)).toBe('Doa tahlil · Mak');
  });

  it('uses what was typed for "Others", and the word "Others" when nothing was', () => {
    expect(suggestedLabel(fields({ occasion: 'other', occasionOther: ' Reunion ' }), tell)).toBe(
      'Reunion · Mak',
    );
    expect(suggestedLabel(fields({ occasion: 'other' }), tell)).toBe('Others · Mak');
  });

  it('is only the occasion when there is nobody to name, and only the person with no occasion', () => {
    expect(
      suggestedLabel(fields({ occasion: 'ramadan', recipientName: '', relationship: null }), tell),
    ).toBe('Ramadan');
    expect(suggestedLabel(fields({ occasion: 'none' }), tell)).toBe('Mak');
    expect(suggestedLabel(fields({ occasion: 'none', recipientName: '' }), tell)).toBe('Mother');
  });
});

describe('R-YR-04 how a date is written', () => {
  it('writes a month and day without a year', () => {
    expect(monthDayText('03-02' as MonthDay)).toBe('2 March');
    expect(monthDayText('02-29' as MonthDay)).toBe('29 February');
    expect(monthDayText('12-25' as MonthDay)).toBe('25 December');
  });

  it('adds the weekday', () => {
    expect(weekdayAndDate('2027-03-02' as CivilDate)).toBe('Tue, 2 March');
    expect(weekdayAndDate('2027-03-07' as CivilDate)).toBe('Sun, 7 March');
  });

  it('says Today, Tomorrow or in n days', () => {
    expect(whenText(0, tell)).toBe('Today');
    expect(whenText(1, tell)).toBe('Tomorrow');
    expect(whenText(5, tell)).toBe('in 5 days');
  });
});

const reminder = (id: string, over: Partial<StoredReminder> = {}): StoredReminder => ({
  id,
  label: id,
  monthDay: '03-05' as MonthDay,
  occasion: 'birthday',
  category: 'individual',
  recipientName: 'Mak',
  relationship: 'mother',
  relationshipSide: null,
  relationshipLine: null,
  lastAmountMinor: 5000,
  lastCurrency: 'SGD',
  lastDate: '2026-03-05' as CivilDate,
  sourceDonationId: 'd1',
  ...over,
});

const TODAY = '2027-03-05' as CivilDate;

describe('R-YR-04 Dates to remember', () => {
  it('lists what is due this week, soonest first, and nothing later', () => {
    const cards = dueCards(
      [
        reminder('later', { monthDay: '03-12' as MonthDay }),
        reminder('weekend', { monthDay: '03-07' as MonthDay }),
        reminder('today'),
        reminder('far', { monthDay: '04-01' as MonthDay }),
        reminder('tomorrow', { monthDay: '03-06' as MonthDay }),
      ],
      TODAY,
      tell,
    );
    expect(cards.map((card) => [card.id, card.when, card.isToday])).toEqual([
      ['today', 'Today', true],
      ['tomorrow', 'Tomorrow', false],
      ['weekend', 'in 2 days', false],
      ['later', 'in 7 days', false],
    ]);
  });

  it('shows the name, the weekday and date, and what was given last time', () => {
    expect(dueCards([reminder('Mak’s birthday')], TODAY, tell)).toEqual([
      {
        id: 'Mak’s birthday',
        title: 'Mak’s birthday',
        dateText: 'Fri, 5 March',
        lastText: 'Last time you gave S$50.00',
        lastSpoken: 'Last time you gave 50.00 Singapore dollars',
        when: 'Today',
        isToday: true,
      },
    ]);
  });

  it('leaves out the last gift when none is kept', () => {
    const none = { lastAmountMinor: null, lastCurrency: null, lastDate: null };
    const noCurrency = { lastCurrency: null };
    for (const over of [none, noCurrency, { lastAmountMinor: null }]) {
      const [card] = dueCards([reminder('r', over)], TODAY, tell);
      expect(card?.lastText).toBeNull();
      expect(card?.lastSpoken).toBeNull();
    }
  });

  it('moves a 29 February reminder to 28 February in a year without one', () => {
    const cards = dueCards(
      [reminder('leap', { monthDay: '02-29' as MonthDay })],
      '2027-02-27' as CivilDate,
      tell,
    );
    expect(cards.map((card) => [card.dateText, card.when])).toEqual([
      ['Sun, 28 February', 'Tomorrow'],
    ]);
  });

  it('has nothing to show with no reminders', () => {
    expect(dueCards([], TODAY, tell)).toEqual([]);
  });
});

describe('R-YR-06 the Profile list', () => {
  it('shows each name with its date', () => {
    expect(profileRows([reminder('a', { monthDay: '03-02' as MonthDay, label: 'Dad' })])).toEqual([
      { id: 'a', title: 'Dad', subtitle: '2 March' },
    ]);
  });
});

describe('R-LOG-07 the Log form from a reminder', () => {
  const context: FormContext = {
    home: { homeCountry: 'SG', homeCurrency: 'SGD' },
    maritalStatus: 'single',
    today: TODAY,
  };

  it('fills who, why and last time’s amount, and ticks the reminder under its own name', () => {
    const preset = presetFromReminder(
      reminder('r1', {
        label: "Mak's birthday",
        relationshipSide: 'mine',
        relationshipLine: 'maternal',
      }),
      context,
    );
    expect(preset.draft).toMatchObject({
      where: 'home',
      category: 'individual',
      relationship: 'mother',
      side: 'mine',
      line: 'maternal',
      recipientName: 'Mak',
      occasion: 'birthday',
      amountText: '50',
      date: TODAY,
    });
    expect(preset.reminder).toEqual({ on: true, label: "Mak's birthday" });
  });

  it('leaves the amount blank when last time was in another currency, or unknown', () => {
    expect(
      presetFromReminder(reminder('r', { lastCurrency: 'MYR' }), context).draft.amountText,
    ).toBe('');
    expect(
      presetFromReminder(reminder('r', { lastAmountMinor: null, lastCurrency: null }), context)
        .draft.amountText,
    ).toBe('');
  });

  it('works for a mosque, with its name and no relationship', () => {
    const preset = presetFromReminder(
      reminder('r', {
        category: 'mosque',
        recipientName: 'Masjid Sultan',
        relationship: null,
        occasion: 'none',
      }),
      context,
    );
    expect(preset.draft).toMatchObject({
      category: 'mosque',
      recipientName: 'Masjid Sultan',
      relationship: null,
      occasion: 'none',
    });
  });

  it('keeps no name for an individual who had none', () => {
    expect(
      presetFromReminder(reminder('r', { recipientName: null }), context).draft.recipientName,
    ).toBe('');
  });

  it('starts from the same form as a new entry otherwise', () => {
    const { draft } = presetFromReminder(reminder('r'), context);
    const fresh = initialDraft(context);
    expect(draft).toMatchObject({
      givingType: fresh.givingType,
      onBehalf: fresh.onBehalf,
      note: '',
      occasionOther: '',
    });
  });
});

describe('the reminder in a route parameter', () => {
  it('reads an ID, the first of a list, and ignores blanks', () => {
    expect(reminderIdFromParam('abc')).toBe('abc');
    expect(reminderIdFromParam(['abc', 'def'])).toBe('abc');
    expect(reminderIdFromParam(undefined)).toBeUndefined();
    expect(reminderIdFromParam('')).toBeUndefined();
    expect(reminderIdFromParam([])).toBeUndefined();
  });
});
