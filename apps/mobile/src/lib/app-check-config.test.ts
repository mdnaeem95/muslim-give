import { appCheckProviders } from './app-check-config';

describe('appCheckProviders (spec 12.5)', () => {
  it('uses real attestation in production, and ignores a debug token there', () => {
    const real = {
      android: { provider: 'playIntegrity' },
      apple: { provider: 'appAttestWithDeviceCheckFallback' },
    };
    expect(appCheckProviders('production', undefined)).toEqual(real);
    expect(appCheckProviders('production', 'leaked-debug-token')).toEqual(real);
  });

  it('uses real attestation when the environment is missing or unknown', () => {
    for (const environment of [undefined, null, '', 'prod', 'Staging', 7]) {
      expect(appCheckProviders(environment, 'token').android.provider).toBe('playIntegrity');
      expect(appCheckProviders(environment, 'token').apple.provider).toBe(
        'appAttestWithDeviceCheckFallback',
      );
    }
  });

  it('uses the debug provider with the given token in development and staging', () => {
    for (const environment of ['development', 'staging']) {
      expect(appCheckProviders(environment, 'abc-123')).toEqual({
        android: { provider: 'debug', debugToken: 'abc-123' },
        apple: { provider: 'debug', debugToken: 'abc-123' },
      });
    }
  });

  it('lets the debug provider make its own token when none was given', () => {
    for (const token of [undefined, null, '', 5]) {
      expect(appCheckProviders('development', token)).toEqual({
        android: { provider: 'debug' },
        apple: { provider: 'debug' },
      });
    }
  });
});
