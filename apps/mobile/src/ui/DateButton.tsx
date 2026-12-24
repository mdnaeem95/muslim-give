import type { CivilDate } from '@muslim-give/domain';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { Platform, Pressable, View } from 'react-native';
import { pickedDate, pickerParts } from '../lib/log-view';
import { localMoment } from '../platform/system-clock';
import { AppText } from './AppText';
import { touchTarget } from './touch';

const NOON = 12;
const END_OF_DAY_HOUR = 23;
const END_OF_DAY_MINUTE = 59;

/**
 * The date of a gift, shown as the phone's own date picker with today as the latest choice (spec 15,
 * spec 10.1). On iOS it is the compact picker, which opens a calendar when pressed. On Android it is
 * the date text, which opens the Material date dialog. `text` is the date as the app writes it.
 */
export function DateButton({
  date,
  today,
  text,
  label,
  hint,
  onPick,
}: {
  readonly date: string;
  readonly today: CivilDate;
  readonly text: string;
  readonly label: string;
  readonly hint: string;
  readonly onPick: (date: CivilDate) => void;
}): React.JSX.Element {
  const chosen = pickerParts(date, today);
  const latest = pickerParts(today, today);
  // Noon keeps the chosen day the same whichever way daylight saving moves the clock.
  const value = localMoment(chosen.year, chosen.month, chosen.day, NOON, 0);
  const maximumDate = localMoment(
    latest.year,
    latest.month,
    latest.day,
    END_OF_DAY_HOUR,
    END_OF_DAY_MINUTE,
  );
  // `onValueChange` is called only when a date is chosen; dismissing the picker is a separate call.
  const choose = (_event: unknown, picked: Date | undefined): void => {
    if (picked === undefined) return;
    onPick(pickedDate(picked.getFullYear(), picked.getMonth() + 1, picked.getDate(), today));
  };

  if (Platform.OS === 'ios') {
    return (
      <View style={{ alignItems: 'center', minHeight: touchTarget, justifyContent: 'center' }}>
        <DateTimePicker
          value={value}
          mode="date"
          display="compact"
          maximumDate={maximumDate}
          onValueChange={choose}
        />
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${text}`}
      accessibilityHint={hint}
      onPress={() => {
        DateTimePickerAndroid.open({ value, mode: 'date', maximumDate, onValueChange: choose });
      }}
      style={{ minHeight: touchTarget, justifyContent: 'center' }}
    >
      <AppText weight="semibold" color="primaryText" center>
        {text}
      </AppText>
    </Pressable>
  );
}
