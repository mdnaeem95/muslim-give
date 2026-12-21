import type { CivilDate } from './dates/civil-date.js';
import {
  REMINDER_LABEL_MAX,
  initialReminder,
  reminderMonthDay,
  resolveReminderLabel,
} from './reminder-form.js';

describe('spec 10.6 the reminder part of the Log form', () => {
  it('starts off with no name', () => {
    expect(initialReminder).toEqual({ on: false, label: '' });
  });

  it('R-YR-01 uses what the person typed, trimmed', () => {
    expect(resolveReminderLabel("  Mak's birthday ", "Mother's birthday")).toBe("Mak's birthday");
  });

  it('R-YR-01 falls back to the suggested name when the box is blank', () => {
    expect(resolveReminderLabel('   ', "Mother's birthday")).toBe("Mother's birthday");
    expect(resolveReminderLabel('', 'Anniversary')).toBe('Anniversary');
  });

  it('cuts a long name to the limit, without leaving a trailing space', () => {
    const typed = `${'a'.repeat(REMINDER_LABEL_MAX - 1)} bcd`;
    expect(resolveReminderLabel(typed, 'x')).toBe('a'.repeat(REMINDER_LABEL_MAX - 1));
    expect(resolveReminderLabel('', 'b'.repeat(REMINDER_LABEL_MAX + 10))).toHaveLength(
      REMINDER_LABEL_MAX,
    );
  });

  it('never splits a character that takes two code units', () => {
    const typed = `${'a'.repeat(REMINDER_LABEL_MAX - 1)}🎂🎂`;
    const label = resolveReminderLabel(typed, 'x');
    expect(Array.from(label)).toHaveLength(REMINDER_LABEL_MAX);
    expect(label.endsWith('🎂')).toBe(true);
  });

  it('R-YR-03 anchors on the gift’s month and day', () => {
    expect(reminderMonthDay('2027-03-05' as CivilDate)).toBe('03-05');
    expect(reminderMonthDay('2028-02-29' as CivilDate)).toBe('02-29');
  });
});
