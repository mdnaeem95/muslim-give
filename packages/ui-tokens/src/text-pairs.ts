import type { Palette } from './colors.js';

export interface TextPair {
  readonly foreground: keyof Palette;
  readonly background: keyof Palette;
  readonly use: string;
}

/**
 * Every foreground-on-background pairing the design system uses for body text. A unit test checks
 * each one against WCAG AA (4.5:1) in light and dark (spec 6.5). A new pairing is added here first.
 */
export const TEXT_PAIRS: readonly TextPair[] = [
  { foreground: 'text', background: 'surface', use: 'Body text on cards' },
  { foreground: 'text', background: 'background', use: 'Body text on the screen' },
  { foreground: 'textSecondary', background: 'surface', use: 'Labels' },
  { foreground: 'textSecondary', background: 'background', use: 'Neutral tag text' },
  { foreground: 'textMuted', background: 'surface', use: 'Hints and captions on cards' },
  { foreground: 'textMuted', background: 'background', use: 'Captions on the screen' },
  { foreground: 'textMuted', background: 'noteBackground', use: 'Grey note text' },
  { foreground: 'textSecondary', background: 'noteBackground', use: 'Neutral tags and segments' },
  { foreground: 'onPrimary', background: 'primary', use: 'Primary button label' },
  { foreground: 'onPrimary', background: 'primaryDark', use: 'Pressed primary button label' },
  {
    foreground: 'onHero',
    background: 'hero',
    use: 'Text on the emerald panel and the default toast',
  },
  { foreground: 'onHero', background: 'heroNear', use: 'Text on the panel when nearing budget' },
  { foreground: 'onHero', background: 'heroOver', use: 'Text on the panel when over budget' },
  { foreground: 'onHeroMuted', background: 'hero', use: 'Secondary text on the emerald panel' },
  { foreground: 'onHeroMuted', background: 'heroNear', use: 'Secondary text, nearing budget' },
  { foreground: 'onHeroMuted', background: 'heroOver', use: 'Secondary text, over budget' },
  { foreground: 'heroAccent', background: 'hero', use: 'Gold label on the emerald panel' },
  { foreground: 'heroAccent', background: 'heroNear', use: 'Gold label, nearing budget' },
  { foreground: 'heroAccent', background: 'heroOver', use: 'Gold label, over budget' },
  { foreground: 'onDanger', background: 'danger', use: 'Destructive button label' },
  { foreground: 'primaryText', background: 'surface', use: 'Green text on cards' },
  { foreground: 'primaryText', background: 'background', use: 'Links and buttons on the screen' },
  { foreground: 'primaryText', background: 'primaryTint', use: 'Done alert text' },
  { foreground: 'textSecondary', background: 'primaryTint', use: 'Note text on green tint' },
  { foreground: 'warningText', background: 'warningTint', use: 'Nearing-budget alert text' },
  { foreground: 'warningText', background: 'surface', use: 'Warning text on cards' },
  { foreground: 'dangerText', background: 'dangerTint', use: 'Over-budget alert text' },
  { foreground: 'dangerText', background: 'surface', use: 'Error text on cards' },
  { foreground: 'dangerText', background: 'background', use: 'Field error text on the screen' },
];
