import * as Notifications from 'expo-notifications';
import KeyValueStore from 'expo-sqlite/kv-store';
import { Alert, Linking, Platform } from 'react-native';
import { t } from '../i18n';
import { fridayMinutesFrom } from '../lib/friday-time';
import {
  ACTION_NO,
  ACTION_YES,
  CATEGORY_GENERAL,
  CATEGORY_MONTHLY,
  type PermissionState,
  type SchedulePort,
} from '../lib/notification-view';
import { localMoment } from './system-clock';

/**
 * The one file that talks to the phone's notification system (spec 11). The plan, the words and
 * the diff are pure and live in `lib/notification-view.ts`; this only carries them out.
 */

/** Android asks once more after a first refusal; the spec never re-asks, so the first ask is kept. */
const ASKED_KEY = 'notifications.asked';
/** A setting of this phone, not of the account: what a lock screen may show is decided per phone. */
const NAMES_KEY = 'notifications.show_names';
const FRIDAY_TIME_KEY = 'notifications.friday_minutes';

/** Spec 11.2: "Show names in notifications", off until the person turns it on. */
export function readShowNames(): boolean {
  return KeyValueStore.getItemSync(NAMES_KEY) === '1';
}

export function writeShowNames(on: boolean): void {
  KeyValueStore.setItemSync(NAMES_KEY, on ? '1' : '0');
}

/**
 * Spec 10.7, R-FRI-04: when the Friday note comes. Kept on this phone, as scheduled notifications
 * are of this phone and a person may want a different hour on another.
 */
export function readFridayMinutes(): number {
  return fridayMinutesFrom(KeyValueStore.getItemSync(FRIDAY_TIME_KEY));
}

export function writeFridayMinutes(minutes: number): void {
  KeyValueStore.setItemSync(FRIDAY_TIME_KEY, String(minutes));
}

/**
 * Spec 11.2 and 11.3: the Android channels, and what to do with a notification that arrives while
 * the app is open. Channels must exist before Android 13 shows its permission dialog, so this runs
 * when the app starts.
 */
export function configureNotifications(): void {
  Notifications.setNotificationHandler({
    handleNotification: () =>
      Promise.resolve({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: false,
        shouldSetBadge: false,
      }),
  });
  setUpCategories();
  if (Platform.OS !== 'android') return;
  const channels = [
    ['islamic_days', 'notify.channel.islamic_days'],
    ['dates_to_remember', 'notify.channel.dates_to_remember'],
    ['friday', 'notify.channel.friday'],
    ['monthly_giving', 'notify.channel.monthly_giving'],
  ] as const;
  for (const [id, name] of channels) {
    void Notifications.setNotificationChannelAsync(id, {
      name: t(name),
      importance: Notifications.AndroidImportance.DEFAULT,
    });
  }
}

/**
 * Spec 11.2: the buttons on a monthly question, and the iOS placeholder shown where the person
 * hides previews. Pressing a button opens the app, so the write happens with the whole app running.
 */
function setUpCategories(): void {
  const placeholder = { previewPlaceholder: t('notify.placeholder') };
  void Notifications.setNotificationCategoryAsync(CATEGORY_GENERAL, [], placeholder);
  void Notifications.setNotificationCategoryAsync(
    CATEGORY_MONTHLY,
    [
      {
        identifier: ACTION_YES,
        buttonTitle: t('notify.action.yes'),
        options: { opensAppToForeground: true },
      },
      {
        identifier: ACTION_NO,
        buttonTitle: t('notify.action.no'),
        options: { opensAppToForeground: true },
      },
    ],
    placeholder,
  );
}

/** Spec 11.1: whether notifications are allowed, never asked about, or refused. */
export async function readPermission(): Promise<PermissionState> {
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return 'granted';
  if (Platform.OS === 'ios') {
    return current.ios?.status === Notifications.IosAuthorizationStatus.NOT_DETERMINED
      ? 'undetermined'
      : 'denied';
  }
  return KeyValueStore.getItemSync(ASKED_KEY) === '1' ? 'denied' : 'undetermined';
}

/** Shows the system dialog (iOS: alert, sound, badge). Called only after the person agreed. */
export async function requestPermission(): Promise<boolean> {
  KeyValueStore.setItemSync(ASKED_KEY, '1');
  const result = await Notifications.requestPermissionsAsync({
    ios: { allowAlert: true, allowSound: true, allowBadge: true },
  });
  return result.granted;
}

/** Spec 11.1: the short explanation before the system dialog. Resolves true on "Allow". */
export function explainPermission(body: string): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    Alert.alert(
      t('notify.ask.title'),
      body,
      [
        {
          text: t('notify.ask.later'),
          style: 'cancel',
          onPress: () => {
            resolve(false);
          },
        },
        {
          text: t('notify.ask.allow'),
          onPress: () => {
            resolve(true);
          },
        },
      ],
      {
        cancelable: true,
        onDismiss: () => {
          resolve(false);
        },
      },
    );
  });
}

/** Spec 11.1: a refused person turns notifications on in the system settings, never here. */
export function openSystemSettings(): Promise<void> {
  return Linking.openSettings();
}

/** Hands notifications to the system, at the exact local time the plan chose (spec 11.3). */
export const systemSchedule: SchedulePort = {
  scheduledIds: async () =>
    (await Notifications.getAllScheduledNotificationsAsync()).map((request) => request.identifier),
  schedule: async (item) => {
    await Notifications.scheduleNotificationAsync({
      identifier: item.id,
      content: {
        title: item.title,
        body: item.body,
        data: item.data,
        categoryIdentifier: item.category,
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: localMoment(item.at.year, item.at.month, item.at.day, item.at.hour, item.at.minute),
        channelId: item.channel,
      },
    });
  },
  cancel: (id) => Notifications.cancelScheduledNotificationAsync(id),
};

/** What the person did with a notification: tapped it, or pressed one of its buttons. */
export interface NotificationReply {
  /** Identifies this response, so it is handled once. */
  readonly id: string;
  readonly action: string;
  readonly data: unknown;
}

/** The latest notification the person responded to, including the one that opened the app. */
export function useNotificationReply(): NotificationReply | null {
  const response = Notifications.useLastNotificationResponse();
  if (response === undefined || response === null) return null;
  return {
    id: `${response.notification.request.identifier}|${response.actionIdentifier}|${String(response.notification.date)}`,
    action: response.actionIdentifier,
    data: response.notification.request.content.data,
  };
}
