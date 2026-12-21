import { DEFAULT_NOTIFICATION_SETTINGS } from '@muslim-give/domain';
import {
  FRIDAY_DEFAULT_MINUTES,
  FRIDAY_TIMES,
  fridayMinutesFrom,
  fridayMinutesOfChip,
  fridayTimeLabel,
  fridayTimeOptions,
} from './friday-time';

describe('R-FRI-04: the time of the Friday reminder', () => {
  it('is 11:00 unless the person chooses', () => {
    expect(FRIDAY_DEFAULT_MINUTES).toBe(660);
    expect(FRIDAY_DEFAULT_MINUTES).toBe(DEFAULT_NOTIFICATION_SETTINGS.fridayMinutes);
    expect(FRIDAY_TIMES).toContain(FRIDAY_DEFAULT_MINUTES);
  });

  it('offers whole hours from 07:00 to 19:00, every two hours', () => {
    expect(FRIDAY_TIMES).toEqual([420, 540, 660, 780, 900, 1020, 1140]);
  });

  it('writes a time the way a phone in Singapore shows it', () => {
    expect(fridayTimeLabel(0)).toBe('12:00 am');
    expect(fridayTimeLabel(420)).toBe('7:00 am');
    expect(fridayTimeLabel(660)).toBe('11:00 am');
    expect(fridayTimeLabel(720)).toBe('12:00 pm');
    expect(fridayTimeLabel(780)).toBe('1:00 pm');
    expect(fridayTimeLabel(1140)).toBe('7:00 pm');
  });

  it('reads the kept time, and uses 11:00 for nothing or for anything not offered', () => {
    expect(fridayMinutesFrom('780')).toBe(780);
    for (const stored of [null, '', 'noon', '600', '660.5', '-660', '1440']) {
      expect(fridayMinutesFrom(stored)).toBe(660);
    }
  });

  it('makes one chip for each time, and reads a chip back', () => {
    const options = fridayTimeOptions();
    expect(options.map((option) => option.value)).toEqual(FRIDAY_TIMES.map(String));
    expect(options.map((option) => option.label)).toEqual([
      '7:00 am',
      '9:00 am',
      '11:00 am',
      '1:00 pm',
      '3:00 pm',
      '5:00 pm',
      '7:00 pm',
    ]);
    expect(fridayMinutesOfChip('900')).toBe(900);
    expect(fridayMinutesOfChip('901')).toBeUndefined();
    expect(fridayMinutesOfChip('x')).toBeUndefined();
  });
});
