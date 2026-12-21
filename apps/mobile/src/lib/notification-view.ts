import {
  HIJRI_EVENTS,
  type NotificationChannel,
  type NotificationMessage,
  type PlannedNotification,
} from '@muslim-give/domain';
import type { ScheduledEntry } from '@muslim-give/local-db';
import type { Tell } from './dashboard-view';

/** Every identifier this app gives the system starts with this, so it never touches another's. */
export const NOTIFICATION_ID_PREFIX = 'mg:';

/** The iOS and Android notification categories: which buttons a notification carries (spec 11.2). */
export const CATEGORY_GENERAL = 'general';
export const CATEGORY_MONTHLY = 'monthlyconfirm';
/** The two buttons on a monthly confirmation: "Yes, log it" and "It didn't". */
export const ACTION_YES = 'yes';
export const ACTION_NO = 'no';

export type NotificationCategory = typeof CATEGORY_GENERAL | typeof CATEGORY_MONTHLY;

/** A notification ready for the system: the plan's facts turned into words and a time. */
export interface WantedNotification {
  /** The plan's key (spec 11.3). */
  readonly key: string;
  /** Changes when the words or the time change, so a changed notification is replaced. */
  readonly id: string;
  /** The local date and time, `2027-03-05T11:00`. */
  readonly fireAt: string;
  /** The same moment as numbers, in the phone's own time zone (month 1 to 12). */
  readonly at: {
    readonly year: number;
    readonly month: number;
    readonly day: number;
    readonly hour: number;
    readonly minute: number;
  };
  readonly channel: NotificationChannel;
  readonly category: NotificationCategory;
  /** What a tap needs to open the right screen. Strings only, and never an amount or a name. */
  readonly data: Readonly<Record<string, string>>;
  readonly title: string;
  readonly body: string;
}

/** The event as people say it in a sentence; "First day of Ramadan" reads badly there. */
function eventName(code: string, tell: Tell): string {
  if (code === 'ramadan') return tell('notify.event.ramadan');
  return HIJRI_EVENTS.filter((event) => event.code === code)
    .map((event) => event.name)
    .join('');
}

/**
 * Spec 11.2: the words on the lock screen. Amounts never reach this function. A name appears only
 * when the planner was allowed to pass one, and otherwise the text is generic.
 */
export function notificationBody(message: NotificationMessage, tell: Tell): string {
  switch (message.type) {
    case 'islamic_day': {
      const name = eventName(message.eventCode, tell);
      if (message.phase === 'evening_before') {
        return tell(message.expected ? 'notify.islamic.eve.expected' : 'notify.islamic.eve', {
          name,
        });
      }
      return tell(message.expected ? 'notify.islamic.day.expected' : 'notify.islamic.day', {
        name,
      });
    }
    case 'yearly': {
      const soon = message.when === 'in_7_days';
      if (message.label === null) {
        return tell(soon ? 'notify.yearly.soon.generic' : 'notify.yearly.today.generic');
      }
      return tell(soon ? 'notify.yearly.soon' : 'notify.yearly.today', { label: message.label });
    }
    case 'friday':
      return tell('notify.friday');
    case 'monthly_confirm':
      return message.name === null
        ? tell('notify.monthly.generic')
        : tell('notify.monthly', { name: message.name });
  }
}

/** What a tap needs, taken from the plan's facts. Names and amounts are not among them. */
export function notificationData(message: NotificationMessage): Record<string, string> {
  switch (message.type) {
    case 'islamic_day':
      return { type: message.type, eventCode: message.eventCode };
    case 'yearly':
      return { type: message.type, reminderId: message.reminderId };
    case 'friday':
      return { type: message.type };
    case 'monthly_confirm':
      return { type: message.type, ruleId: message.ruleId, month: message.month };
  }
}

/** A short fingerprint of the text and time, so an edit gets a new identifier (FNV-1a, 32 bit). */
function fingerprint(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
  }
  return (hash >>> 0).toString(16);
}

const twoDigits = (value: number): string => String(value).padStart(2, '0');

/** The plan, in words. */
export function wantedFrom(plan: readonly PlannedNotification[], tell: Tell): WantedNotification[] {
  return plan.map((item) => {
    const body = notificationBody(item.message, tell);
    const category = item.message.type === 'monthly_confirm' ? CATEGORY_MONTHLY : CATEGORY_GENERAL;
    const data = { key: item.key, ...notificationData(item.message) };
    const fireAt = `${item.date}T${twoDigits(Math.floor(item.minutes / 60))}:${twoDigits(item.minutes % 60)}`;
    return {
      key: item.key,
      id: `${NOTIFICATION_ID_PREFIX}${item.key}~${fingerprint(`${fireAt}|${category}|${JSON.stringify(data)}|${body}`)}`,
      fireAt,
      at: {
        year: Number(item.date.slice(0, 4)),
        month: Number(item.date.slice(5, 7)),
        day: Number(item.date.slice(8, 10)),
        hour: Math.floor(item.minutes / 60),
        minute: item.minutes % 60,
      },
      channel: item.channel,
      category,
      data,
      title: tell('notify.title'),
      body,
    };
  });
}

export interface ScheduleActions {
  /** System identifiers to cancel: ours that are no longer wanted. */
  readonly cancel: readonly string[];
  /** Notifications to hand to the system. */
  readonly add: readonly WantedNotification[];
}

/**
 * Spec 11.3: only what changed. A wanted notification is left alone when both the table and the
 * system already hold it. One the table lost, or the system lost (a cleared notification centre,
 * a restored phone), is added again. One of ours that is no longer wanted is cancelled, even if
 * the table forgot it.
 */
export function scheduleActions(
  wanted: readonly WantedNotification[],
  stored: readonly ScheduledEntry[],
  system: readonly string[],
): ScheduleActions {
  const wantedIds = new Set<string>(wanted.map((item) => item.id));
  const inSystem = new Set<string>(system);
  const inTable = new Set<string>(stored.map((entry) => entry.notificationId));
  const ours = new Set<string>([
    ...stored.map((entry) => entry.notificationId),
    ...system.filter((id) => id.startsWith(NOTIFICATION_ID_PREFIX)),
  ]);
  const cancel = [...ours].filter((id) => !wantedIds.has(id) && inSystem.has(id));
  const add = wanted.filter((item) => !(inTable.has(item.id) && inSystem.has(item.id)));
  return { cancel, add };
}

/** What the system does with notifications, as far as the schedule needs it. */
export interface SchedulePort {
  scheduledIds(): Promise<string[]>;
  schedule(item: WantedNotification): Promise<void>;
  cancel(id: string): Promise<void>;
}

export interface ScheduleOutcome {
  /** What the table should now say: everything wanted that the system holds. */
  readonly entries: ScheduledEntry[];
  /** How many system calls failed. They are tried again at the next plan. */
  readonly failed: number;
}

/**
 * Brings the system's pending notifications to the wanted list and returns the new table. One
 * failure does not stop the rest, because a half-done schedule heals at the next plan.
 */
export async function syncSchedule(
  wanted: readonly WantedNotification[],
  stored: readonly ScheduledEntry[],
  port: SchedulePort,
): Promise<ScheduleOutcome> {
  const system = await port.scheduledIds();
  const actions = scheduleActions(wanted, stored, system);
  let failed = 0;
  const held = new Set<string>(system);
  for (const id of actions.cancel) {
    try {
      await port.cancel(id);
      held.delete(id);
    } catch {
      failed += 1;
    }
  }
  for (const item of actions.add) {
    try {
      await port.schedule(item);
      held.add(item.id);
    } catch {
      failed += 1;
    }
  }
  return {
    entries: wanted
      .filter((item) => held.has(item.id))
      .map((item) => ({ key: item.key, notificationId: item.id, fireAt: item.fireAt })),
    failed,
  };
}

/** What the system says about permission. `denied` also covers "asked and refused". */
export type PermissionState = 'granted' | 'denied' | 'undetermined';

/**
 * Spec 11.1: what to do when a feature wants notifications. Ask with a short explanation first;
 * after a refusal never show the system dialog again.
 */
export function permissionStep(state: PermissionState): 'proceed' | 'explain' | 'blocked' {
  if (state === 'granted') return 'proceed';
  return state === 'undetermined' ? 'explain' : 'blocked';
}

/** Spec 11.1: Profile says so when notifications are off, with a way to the system settings. */
export function profileNotice(
  state: PermissionState,
  tell: Tell,
): { readonly text: string; readonly action: string } | null {
  return state === 'denied'
    ? { text: tell('notify.off'), action: tell('notify.off.action') }
    : null;
}
