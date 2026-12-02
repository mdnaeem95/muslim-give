import type { Palette } from '@muslim-give/ui-tokens';
import { ALERT_STYLES } from './alert';

export type ToastTone = 'default' | 'near' | 'over';

/**
 * Calm emerald toasts (PR #60): emerald with a gold tick for a normal message, a soft amber card
 * for nearing the budget and a soft red card for over budget. Every tone has its own icon, so the
 * colour is never the only signal (spec 6.5).
 */
export const TOAST_STYLES = {
  default: {
    background: 'hero',
    text: 'onHero',
    badge: 'heroAccent',
    onBadge: 'hero',
    icon: ALERT_STYLES.done.icon,
  },
  near: {
    background: 'warningTint',
    text: 'warningText',
    badge: 'warning',
    onBadge: 'warningText',
    icon: ALERT_STYLES.near.icon,
  },
  over: {
    background: 'dangerTint',
    text: 'dangerText',
    badge: 'danger',
    onBadge: 'onDanger',
    icon: ALERT_STYLES.over.icon,
  },
} as const satisfies Readonly<
  Record<
    ToastTone,
    {
      readonly background: keyof Palette;
      readonly text: keyof Palette;
      readonly badge: keyof Palette;
      readonly onBadge: keyof Palette;
      readonly icon: { readonly ios: string; readonly android: string };
    }
  >
>;

const MIN_MS = 4000;
const MAX_MS = 10000;
const FREE_CHARACTERS = 40;
const MS_PER_EXTRA_CHARACTER = 60;

/**
 * How long a toast stays: four seconds, plus time to read anything longer than a short line, up
 * to ten seconds. Messages such as "over this month's budget" carry real information, so a long
 * one must not vanish before it can be read.
 */
export function toastDurationMs(message: string): number {
  const extra = Math.max(0, message.length - FREE_CHARACTERS) * MS_PER_EXTRA_CHARACTER;
  return Math.min(MAX_MS, MIN_MS + extra);
}
