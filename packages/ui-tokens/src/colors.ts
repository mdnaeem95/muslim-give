/**
 * Spec 6.5: colour tokens live here and nowhere else. Names are semantic so light and dark share one
 * vocabulary. The "calm emerald" refresh (PR #60) replaced the prototype's greys with a warm ivory
 * ground, a deeper emerald and a gold accent; the prototype names in comments are where each came from.
 */
export interface Palette {
  /** --bg: screen background. */
  readonly background: string;
  /** --white: cards and inputs. */
  readonly surface: string;
  /** --ink: body text. */
  readonly text: string;
  /** --anth: labels and secondary text. */
  readonly textSecondary: string;
  /** --grey: hints and captions. */
  readonly textMuted: string;
  /** --line: 1 px rules and borders. */
  readonly line: string;
  /** --green: fills, buttons, focus. Text on it uses `onPrimary`. */
  readonly primary: string;
  /** --green-dk: pressed buttons. */
  readonly primaryDark: string;
  /** --green-lt: tinted backgrounds. */
  readonly primaryTint: string;
  /** Green used as text. The prototype's #00893D on its own tint is 3.95:1, below AA. */
  readonly primaryText: string;
  readonly onPrimary: string;
  /** --warn: fills and borders for over-budget and destructive actions. */
  readonly danger: string;
  readonly onDanger: string;
  /** --warn-lt. */
  readonly dangerTint: string;
  /** Text on `dangerTint` and on `surface`. */
  readonly dangerText: string;
  /** --amber: fills and borders for nearing budget. */
  readonly warning: string;
  /** --amber-lt. */
  readonly warningTint: string;
  /** Text on `warningTint` and on `surface`. */
  readonly warningText: string;
  /** The prototype's grey note background (#EEF0F2). */
  readonly noteBackground: string;
  /** Borders of inputs and chips: stronger than `line`, which only separates areas. */
  readonly fieldBorder: string;
  /** The empty part of the budget meter on a card. */
  readonly meterTrack: string;
  /** The deep emerald panel of the Dashboard budget card, and the default toast. */
  readonly hero: string;
  /** The same panel when the budget is nearing its limit. */
  readonly heroNear: string;
  /** The same panel when the budget is over. */
  readonly heroOver: string;
  /** Text on any hero panel. */
  readonly onHero: string;
  /** Secondary text on any hero panel. */
  readonly onHeroMuted: string;
  /** Gold: the label, the star and the toast check on a hero panel. */
  readonly heroAccent: string;
  /** Meter fills on a hero panel, one per budget state. */
  readonly heroMeterOk: string;
  readonly heroMeterNear: string;
  readonly heroMeterOver: string;
}

export const lightPalette: Palette = {
  background: '#F7F3EA',
  surface: '#FFFFFF',
  text: '#1B2B25',
  textSecondary: '#3F4E47',
  textMuted: '#55645D',
  line: '#E4DDCC',
  primary: '#0E6B47',
  primaryDark: '#0A4F35',
  primaryTint: '#DDEFE5',
  primaryText: '#0A4F35',
  onPrimary: '#FFFFFF',
  danger: '#C8102E',
  onDanger: '#FFFFFF',
  dangerTint: '#FDECEF',
  dangerText: '#7A0F27',
  warning: '#E3B04B',
  warningTint: '#FFF4DC',
  warningText: '#5E3C00',
  noteBackground: '#EFE9DA',
  fieldBorder: '#D9D1BC',
  meterTrack: '#E6E0CF',
  hero: '#0A4F35',
  heroNear: '#5E3C00',
  heroOver: '#7A0F27',
  onHero: '#FFFFFF',
  onHeroMuted: '#E7EFEA',
  heroAccent: '#E3C26B',
  heroMeterOk: '#8EE0B2',
  heroMeterNear: '#F3C45E',
  heroMeterOver: '#FF9AA8',
};

/** Defined now so screens never hard-code colours; launch ships light only (spec 6.5, 22). */
export const darkPalette: Palette = {
  background: '#14181C',
  surface: '#1E2328',
  text: '#F2F4F5',
  textSecondary: '#C9D0D6',
  textMuted: '#A9B2BB',
  line: '#3C4146',
  primary: '#0B7A50',
  primaryDark: '#095E3E',
  primaryTint: '#16301F',
  primaryText: '#6FD99D',
  onPrimary: '#FFFFFF',
  danger: '#C8102E',
  onDanger: '#FFFFFF',
  dangerTint: '#3F1520',
  dangerText: '#FFB3BE',
  warning: '#E3B04B',
  warningTint: '#3A2E0F',
  warningText: '#F6D48A',
  noteBackground: '#262C32',
  fieldBorder: '#4A5158',
  meterTrack: '#3C4146',
  hero: '#0A3D2A',
  heroNear: '#4A2F00',
  heroOver: '#5E0C1E',
  onHero: '#FFFFFF',
  onHeroMuted: '#D5E3DB',
  heroAccent: '#E3C26B',
  heroMeterOk: '#8EE0B2',
  heroMeterNear: '#F3C45E',
  heroMeterOver: '#FF9AA8',
};

export type ColorMode = 'light' | 'dark';

export const palettes: Readonly<Record<ColorMode, Palette>> = {
  light: lightPalette,
  dark: darkPalette,
};
