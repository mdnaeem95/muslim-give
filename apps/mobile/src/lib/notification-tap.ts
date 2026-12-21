import { parseMonthKey, type MonthKey } from '@muslim-give/domain';
import type { AnswerOutcome } from '@muslim-give/local-db';
import type { Tell } from './dashboard-view';
import { formatMinor } from './money-format';
import { ACTION_NO, ACTION_YES } from './notification-view';

/** Where a tap or a button on one of our notifications leads (spec 11.2). */
export type TapTarget =
  /** The Log tab with one preset: an occasion (special day) or a reminder (yearly date). */
  | { readonly kind: 'log'; readonly param: 'occasion' | 'reminder'; readonly value: string }
  | { readonly kind: 'dashboard' }
  /** "Yes, log it" or "It didn't" on a monthly confirmation: the app opens and applies it. */
  | {
      readonly kind: 'answer';
      readonly ruleId: string;
      readonly month: MonthKey;
      readonly wentOut: boolean;
    };

function field(data: unknown, name: string): string | null {
  if (typeof data !== 'object' || data === null) return null;
  const value = (data as Record<string, unknown>)[name];
  return typeof value === 'string' && value !== '' ? value : null;
}

/**
 * What to do for a response to a notification. `data` is what the notification carried and
 * `action` is the button, or anything else for a plain tap. Null means it is not one of ours, or
 * says nothing the app can use, and nothing should happen.
 */
export function tapTarget(data: unknown, action: string): TapTarget | null {
  switch (field(data, 'type')) {
    case 'islamic_day': {
      const value = field(data, 'eventCode');
      return value === null ? { kind: 'dashboard' } : { kind: 'log', param: 'occasion', value };
    }
    case 'yearly': {
      const value = field(data, 'reminderId');
      return value === null ? { kind: 'dashboard' } : { kind: 'log', param: 'reminder', value };
    }
    case 'friday':
      return { kind: 'dashboard' };
    case 'monthly_confirm': {
      const ruleId = field(data, 'ruleId');
      const month = parseMonthKey(field(data, 'month') ?? '');
      if (ruleId === null || !month.ok || (action !== ACTION_YES && action !== ACTION_NO)) {
        return { kind: 'dashboard' };
      }
      return { kind: 'answer', ruleId, month: month.value, wentOut: action === ACTION_YES };
    }
    case null:
    default:
      return null;
  }
}

/** What to tell the person after a button was pressed, or null when nothing changed. */
export function answerToast(
  outcome: AnswerOutcome,
  tell: Tell,
): { readonly message: string; readonly tone: 'default' | 'over' } | null {
  switch (outcome.status) {
    case 'logged':
      return {
        message: tell('log.saved', { amount: formatMinor(outcome.amountMinor, outcome.currency) }),
        tone: 'default',
      };
    case 'declined':
      return { message: tell('monthly.confirm.skipped'), tone: 'default' };
    case 'not_found':
      return null;
    case 'failed':
      return { message: tell('monthly.confirm.failed'), tone: 'over' };
  }
}
