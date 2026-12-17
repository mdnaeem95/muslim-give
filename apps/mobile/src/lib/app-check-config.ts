/** The providers App Check can use on each platform (spec 12.5). */
export type AndroidProvider = 'playIntegrity' | 'debug';
export type AppleProvider = 'appAttestWithDeviceCheckFallback' | 'debug';

export interface AppCheckProviders {
  readonly android: { readonly provider: AndroidProvider; readonly debugToken?: string };
  readonly apple: { readonly provider: AppleProvider; readonly debugToken?: string };
}

/**
 * Which App Check provider each platform uses. Only a development or staging build may use the
 * debug provider, with the debug token the build was given; an environment that is not exactly
 * one of those, and every production build, gets the real attestation (Play Integrity on Android,
 * App Attest with a DeviceCheck fallback on iOS). A debug token in a production build is ignored.
 */
export function appCheckProviders(environment: unknown, debugToken: unknown): AppCheckProviders {
  if (environment !== 'development' && environment !== 'staging') {
    return {
      android: { provider: 'playIntegrity' },
      apple: { provider: 'appAttestWithDeviceCheckFallback' },
    };
  }
  const token = typeof debugToken === 'string' && debugToken !== '' ? { debugToken } : {};
  return { android: { provider: 'debug', ...token }, apple: { provider: 'debug', ...token } };
}
