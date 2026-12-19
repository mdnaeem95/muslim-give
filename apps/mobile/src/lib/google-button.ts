/**
 * The "Sign in with Google" button when it is drawn by the app at the full width of the screen,
 * built the way Google's branding guidelines allow for a custom button: Google's own G (the
 * "no text" square from Google's neutral set, untouched), the neutral fill with no stroke, the
 * wording Google permits, and Google Sans Medium 14/20 in #1F1F1F. The G is never resized or
 * redrawn; the padding is Google's (Android and Web: 12, 10, 12; iOS: 16, 12, 16).
 */

/** The registered name of the bundled Google Sans Medium file (assets/fonts/google-sans). */
export const GOOGLE_SANS_MEDIUM = 'GoogleSans-Medium';

/** Neutral theme: the fill is also the background of Google's G image, so the two meet unseen. */
export const GOOGLE_NEUTRAL_FILL = '#F2F2F2';
export const GOOGLE_TEXT_COLOUR = '#1F1F1F';
export const GOOGLE_FONT_SIZE = 14;
export const GOOGLE_LINE_HEIGHT = 20;

/** The only wordings Google permits on its button. */
export const GOOGLE_BUTTON_TEXTS: readonly string[] = [
  'Sign in with Google',
  'Sign up with Google',
  'Continue with Google',
];

/** The G itself is 20 points square in both of Google's images. */
export const GOOGLE_G_SIZE = 20;

export interface GoogleButtonLayout {
  /** Google's image is a square of this many points (at 1x). */
  readonly imageSize: number;
  /** Empty space between the image edge and the G inside it (the same on all four sides). */
  readonly gInset: number;
  readonly padBeforeG: number;
  readonly padAfterG: number;
  readonly padAfterText: number;
}

export const GOOGLE_LAYOUT = {
  android: { imageSize: 40, gInset: 10, padBeforeG: 12, padAfterG: 10, padAfterText: 12 },
  ios: { imageSize: 44, gInset: 12, padBeforeG: 16, padAfterG: 12, padAfterText: 16 },
} as const satisfies Record<'android' | 'ios', GoogleButtonLayout>;

/** How far from the button's left edge Google's image starts, so the G sits `padBeforeG` in. */
export const imageOffset = (layout: GoogleButtonLayout): number =>
  layout.padBeforeG - layout.gInset;

/** Where the text may start: the right edge of the image, which is `padAfterG` after the G. */
export const textStart = (layout: GoogleButtonLayout): number =>
  imageOffset(layout) + layout.imageSize;
