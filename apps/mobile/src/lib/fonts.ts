/**
 * The app waits for its bundled fonts before drawing the first screen. If loading fails it goes on
 * with the system font rather than a blank screen (a missing font is a look, not a fault the
 * person can fix).
 */
export const fontsReady = (loaded: boolean, error: Error | null): boolean =>
  loaded || error !== null;
